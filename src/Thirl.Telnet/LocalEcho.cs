using System.Buffers;

namespace Thirl.Telnet;

/// <summary>Shows what the user types, for a host that does not.</summary>
internal sealed class LocalEcho
{
    /// <summary>More than anybody takes back one by one, so that a line without an end needs no more memory.</summary>
    private const int MaxTaken = 4096;

    /// <summary>
    /// The columns of each character that the user typed on this line, so that Backspace takes back the
    /// whole of it, and nothing of the host.
    /// </summary>
    private readonly List<byte> _widths = [];

    /// <summary>What the terminal has to print for this input.</summary>
    public ReadOnlyMemory<byte> Show(ReadOnlySpan<byte> input)
    {
        var output = new ArrayBufferWriter<byte>(input.Length + 16);
        foreach (var value in input)
        {
            switch (value)
            {
                case TelnetCode.CarriageReturn:
                    output.Write("\r\n"u8);
                    _widths.Clear();
                    break;
                case (byte)'\b' or 127:
                    TakeBack(output);
                    break;
                case < 32:
                    // As a Unix terminal does. A key such as an arrow must not move the cursor of the terminal.
                    output.Write([(byte)'^', (byte)(value + 64)]);
                    Add(2);
                    break;
                default:
                    output.Write([value]);

                    // Only the first byte of a character in UTF-8 does not start with the bits 10.
                    if ((value & 0xC0) != 0x80)
                    {
                        Add(WidthOf(value));
                    }

                    break;
            }
        }

        return output.WrittenMemory;
    }

    /// <summary>
    /// From the first byte alone: E3 to ED start the characters of Chinese, Japanese and Korean, and F0 and
    /// up the emoji. Rare ones that are as wide are not known here.
    /// </summary>
    private static byte WidthOf(byte first)
    {
        return first is (>= 0xE3 and <= 0xED) or >= 0xF0 ? (byte)2 : (byte)1;
    }

    private void Add(byte width)
    {
        if (_widths.Count == MaxTaken)
        {
            _widths.RemoveRange(0, MaxTaken / 2);
        }

        _widths.Add(width);
    }

    private void TakeBack(ArrayBufferWriter<byte> output)
    {
        if (_widths.Count == 0)
        {
            return;
        }

        for (var column = 0; column < _widths[^1]; column++)
        {
            output.Write("\b \b"u8);
        }

        _widths.RemoveAt(_widths.Count - 1);
    }
}
