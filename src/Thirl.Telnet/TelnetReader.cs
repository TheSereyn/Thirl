using System.Buffers;
using System.Text;

namespace Thirl.Telnet;

/// <summary>
/// Reads what a host sends, takes the commands of Telnet out of it, and answers them. It holds a few bytes
/// between two packets and no more, whatever the host sends.
/// </summary>
internal sealed class TelnetReader
{
    /// <summary>The longest value of an option that Thirl understands is one byte after the option.</summary>
    private const int MaxValue = 8;

    /// <summary>For each option, what the two sides agreed that the host does.</summary>
    private readonly Agreement[] _host = new Agreement[256];

    /// <summary>For each option, what they agreed that Thirl does.</summary>
    private readonly Agreement[] _ours = new Agreement[256];
    private readonly byte[] _value = new byte[MaxValue];
    private readonly ArrayBufferWriter<byte> _replies = new();
    private int _valueLength;
    private State _state;
    private byte _command;
    private volatile bool _hostEchoes;
    private volatile bool _sendsBinary;
    private volatile bool _sendsSize;
    private bool _owesSize;

    private enum Agreement : byte
    {
        No,

        /// <summary>Thirl said no, and does not repeat it until the other side takes its wish back.</summary>
        Refused,
        Yes,
    }

    private enum State
    {
        Text,
        AfterCarriageReturn,
        Command,
        Option,
        Value,
        CommandInValue,
    }

    /// <summary>The host shows what the user types, so Thirl does not.</summary>
    public bool HostEchoes => _hostEchoes;

    /// <summary>Enter is one byte, as in any other text.</summary>
    public bool SendsBinary => _sendsBinary;

    /// <summary>The host wants to know the size of the terminal.</summary>
    public bool SendsSize => _sendsSize;

    /// <summary>Whether the host has begun to want the size since the last call, and so does not know it yet.</summary>
    public bool TakeOwedSize()
    {
        var owes = _owesSize && _sendsSize;
        _owesSize = false;
        return owes;
    }

    /// <summary>Writes the text in what the host sent to the output, and returns what to send back.</summary>
    public ReadOnlyMemory<byte> Read(ReadOnlySpan<byte> received, IBufferWriter<byte> output)
    {
        _replies.ResetWrittenCount();
        while (!received.IsEmpty)
        {
            if (_state == State.Text)
            {
                var length = received.IndexOfAny(TelnetCode.Special);
                output.Write(length < 0 ? received : received[..length]);
                received = length < 0 ? [] : received[length..];
                if (received.IsEmpty)
                {
                    break;
                }
            }

            ReadByte(received[0], output);
            received = received[1..];
        }

        return _replies.WrittenMemory;
    }

    private void ReadByte(byte value, IBufferWriter<byte> output)
    {
        switch (_state)
        {
            case State.AfterCarriageReturn when value == 0 && _host[TelnetCode.Binary] != Agreement.Yes:
                // The host sends a lone carriage return this way.
                _state = State.Text;
                break;
            case State.Text or State.AfterCarriageReturn:
                _state = value switch
                {
                    TelnetCode.Command => State.Command,
                    TelnetCode.CarriageReturn => State.AfterCarriageReturn,
                    _ => State.Text,
                };
                if (_state != State.Command)
                {
                    output.Write([value]);
                }

                break;
            case State.Command:
                ReadCommand(value, output);
                break;
            case State.Option:
                _state = State.Text;
                Negotiate(_command, value);
                break;
            case State.Value when value == TelnetCode.Command:
                _state = State.CommandInValue;
                break;
            case State.Value:
                Keep(value);
                break;
            case State.CommandInValue when value == TelnetCode.Command:
                _state = State.Value;
                Keep(value);
                break;
            case State.CommandInValue:
                // Anything but the end is a mistake of the host, and the next command counts again.
                _state = State.Text;
                if (value == TelnetCode.SubnegotiationEnd)
                {
                    Answer(_value.AsSpan(0, _valueLength));
                }
                else
                {
                    ReadCommand(value, output);
                }

                break;
        }
    }

    private void ReadCommand(byte command, IBufferWriter<byte> output)
    {
        _state = State.Text;
        switch (command)
        {
            case TelnetCode.Command:
                output.Write([command]);
                break;
            case TelnetCode.Will or TelnetCode.Wont or TelnetCode.Do or TelnetCode.Dont:
                _command = command;
                _state = State.Option;
                break;
            case TelnetCode.Subnegotiation:
                _valueLength = 0;
                _state = State.Value;
                break;
            default:
                // Such as "go ahead" and "no operation". None asks for an answer that matters here.
                break;
        }
    }

    /// <summary>A longer value than Thirl understands counts as one that it does not know.</summary>
    private void Keep(byte value)
    {
        if (_valueLength < MaxValue)
        {
            _value[_valueLength++] = value;
        }
    }

    /// <summary>
    /// Agrees or refuses, and answers only when that changes something. So two sides cannot go on answering
    /// each other.
    /// </summary>
    private void Negotiate(byte command, byte option)
    {
        var isAboutHost = command is TelnetCode.Will or TelnetCode.Wont;
        var agreements = isAboutHost ? _host : _ours;
        var isWanted = command is TelnetCode.Will or TelnetCode.Do;
        var isPossible = isAboutHost
            ? option is TelnetCode.Binary or TelnetCode.Echo or TelnetCode.SuppressGoAhead
            : option is TelnetCode.Binary or TelnetCode.SuppressGoAhead or TelnetCode.TerminalType or TelnetCode.WindowSize;

        var last = agreements[option];
        var next = !isWanted ? Agreement.No : isPossible ? Agreement.Yes : Agreement.Refused;
        agreements[option] = next;
        _hostEchoes = _host[TelnetCode.Echo] == Agreement.Yes;
        _sendsBinary = _ours[TelnetCode.Binary] == Agreement.Yes;
        _sendsSize = _ours[TelnetCode.WindowSize] == Agreement.Yes;

        _owesSize |= !isAboutHost && option == TelnetCode.WindowSize && last != next && next == Agreement.Yes;

        // To take back a wish that was refused changes nothing.
        if (last == next || (last == Agreement.Refused && next == Agreement.No))
        {
            return;
        }

        var (yes, no) = isAboutHost ? (TelnetCode.Do, TelnetCode.Dont) : (TelnetCode.Will, TelnetCode.Wont);
        _replies.Write([TelnetCode.Command, next == Agreement.Yes ? yes : no, option]);
    }

    private void Answer(ReadOnlySpan<byte> value)
    {
        if (value is [TelnetCode.TerminalType, TelnetCode.Send] && _ours[TelnetCode.TerminalType] == Agreement.Yes)
        {
            _replies.Write([TelnetCode.Command, TelnetCode.Subnegotiation, TelnetCode.TerminalType, TelnetCode.Is]);
            _replies.Write(Encoding.ASCII.GetBytes(Sessions.TerminalType.Name));
            _replies.Write([TelnetCode.Command, TelnetCode.SubnegotiationEnd]);
        }
    }
}
