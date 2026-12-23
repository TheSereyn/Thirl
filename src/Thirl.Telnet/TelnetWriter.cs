using System.Buffers;
using System.Buffers.Binary;
using Thirl.Sessions;

namespace Thirl.Telnet;

/// <summary>Puts what goes to the host in the form of Telnet.</summary>
internal static class TelnetWriter
{
    private const byte CarriageReturn = 13;

    private static readonly SearchValues<byte> _special = SearchValues.Create(TelnetCode.Command, CarriageReturn);

    public static ReadOnlySpan<byte> Break => [TelnetCode.Command, TelnetCode.Break];

    /// <summary>What the user typed or pasted.</summary>
    /// <param name="input">In which Enter is a carriage return.</param>
    /// <param name="isBinary">Every byte then goes as it is, apart from the one that starts a command.</param>
    /// <param name="hostEchoes">
    /// The host then works key by key, and takes a carriage return for Enter. One that does not wants whole
    /// lines, with the end that Telnet gives them.
    /// </param>
    public static ReadOnlyMemory<byte> Input(ReadOnlySpan<byte> input, bool isBinary, bool hostEchoes)
    {
        var output = new ArrayBufferWriter<byte>(input.Length + 16);
        while (input.IndexOfAny(_special) is >= 0 and var length)
        {
            output.Write(input[..(length + 1)]);
            if (input[length] == TelnetCode.Command)
            {
                output.Write([TelnetCode.Command]);
            }
            else if (!isBinary)
            {
                output.Write(hostEchoes ? "\0"u8 : "\n"u8);
            }

            input = input[(length + 1)..];
        }

        output.Write(input);
        return output.WrittenMemory;
    }

    public static ReadOnlyMemory<byte> Size(TerminalSize size)
    {
        Span<byte> value = stackalloc byte[4];
        BinaryPrimitives.WriteUInt16BigEndian(value, (ushort)size.Columns);
        BinaryPrimitives.WriteUInt16BigEndian(value[2..], (ushort)size.Rows);

        var output = new ArrayBufferWriter<byte>(16);
        output.Write([TelnetCode.Command, TelnetCode.Subnegotiation, TelnetCode.WindowSize]);
        output.Write(Input(value, isBinary: true, hostEchoes: false).Span);
        output.Write([TelnetCode.Command, TelnetCode.SubnegotiationEnd]);
        return output.WrittenMemory;
    }
}
