namespace Thirl.Sessions;

/// <summary>Text that the user pasted, as the terminal sends it: maybe between marks that tell it from typing.</summary>
internal static class PastedText
{
    /// <summary>What comes after a paste, for a program that asked for it.</summary>
    public static ReadOnlyMemory<byte> End { get; } = "\e[201~"u8.ToArray();

    private static ReadOnlySpan<byte> Start => "\e[200~"u8;

    /// <summary>Each line with its end. The last one can have none.</summary>
    public static IEnumerable<ReadOnlyMemory<byte>> Lines(ReadOnlyMemory<byte> text)
    {
        while (!text.IsEmpty)
        {
            var end = text.Span.IndexOfAny((byte)'\r', (byte)'\n');
            var length = end < 0 ? text.Length : end + 1;
            if (end >= 0 && text.Span[end..].StartsWith("\r\n"u8))
            {
                length++;
            }

            yield return text[..length];
            text = text[length..];
        }
    }

    /// <summary>Whether a line has an end, and the device then works on it.</summary>
    public static bool EndsLine(ReadOnlyMemory<byte> line)
    {
        return line.Span[^1] is (byte)'\r' or (byte)'\n';
    }

    public static bool HasStart(ReadOnlyMemory<byte> line)
    {
        return line.Span.StartsWith(Start);
    }

    public static bool HasEnd(ReadOnlyMemory<byte> line)
    {
        return line.Span.EndsWith(End.Span);
    }

    /// <summary>Whether a line is more than the mark at the end of a paste, which nobody counts as one.</summary>
    public static bool IsText(ReadOnlyMemory<byte> line)
    {
        return !line.Span.SequenceEqual(End.Span);
    }
}
