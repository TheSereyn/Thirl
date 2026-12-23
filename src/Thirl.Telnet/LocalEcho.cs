using System.Buffers;

namespace Thirl.Telnet;

/// <summary>Shows what the user types, for a host that does not.</summary>
internal sealed class LocalEcho
{
    /// <summary>How many characters of the current line are from the user, so that Backspace leaves those of the host.</summary>
    private int _typed;

    /// <summary>What the terminal has to print for this input.</summary>
    public ReadOnlyMemory<byte> Show(ReadOnlySpan<byte> input)
    {
        var output = new ArrayBufferWriter<byte>(input.Length + 16);
        foreach (var value in input)
        {
            switch (value)
            {
                case (byte)'\r':
                    output.Write("\r\n"u8);
                    _typed = 0;
                    break;
                case (byte)'\b' or 127:
                    if (_typed > 0)
                    {
                        output.Write("\b \b"u8);
                        _typed--;
                    }

                    break;
                case < 32 and not (byte)'\t':
                    // As a Unix terminal does. A key such as an arrow must not move the cursor of the terminal.
                    output.Write([(byte)'^', (byte)(value + 64)]);
                    _typed += 2;
                    break;
                default:
                    output.Write([value]);
                    // A character of UTF-8 has one byte that does not start with the bits 10.
                    _typed += (value & 0xC0) == 0x80 ? 0 : 1;
                    break;
            }
        }

        return output.WrittenMemory;
    }
}
