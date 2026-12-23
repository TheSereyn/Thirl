using System.Diagnostics.CodeAnalysis;
using System.Globalization;

namespace Thirl.Sessions;

/// <summary>
/// The hosts that the user trusts, in the format of OpenSSH's <c>known_hosts</c>. It reads the plain
/// form only: wildcards, hashed names and markers are refused, because to skip one could hide that a
/// host is trusted.
/// </summary>
public sealed class KnownHosts
{
    private readonly IReadOnlyList<Line> _lines;

    private KnownHosts(IReadOnlyList<Line> lines)
    {
        _lines = lines;
    }

    /// <exception cref="FormatException">A line cannot be used. Then no host in the text counts as trusted.</exception>
    public static KnownHosts Parse(string text)
    {
        ArgumentNullException.ThrowIfNull(text);

        var lines = text.ReplaceLineEndings("\n").Split('\n');
        // The last line ends with a line break, so nothing follows it.
        var count = lines[^1].Length == 0 ? lines.Length - 1 : lines.Length;
        return new KnownHosts([.. lines.Take(count).Select((line, index) => ParseLine(line, index + 1))]);
    }

    /// <summary>The keys that are trusted for a host on its port. Empty when it is not trusted.</summary>
    public IReadOnlyList<HostKey> KeysOf(HostAddress address)
    {
        var name = NameOf(address);
        return [.. _lines.Where(line => line.Names.Contains(name)).Select(line => line.Key).OfType<HostKey>()];
    }

    /// <summary>Trusts one key for a host, instead of any it had.</summary>
    public KnownHosts WithKey(HostAddress address, HostKey key)
    {
        ArgumentNullException.ThrowIfNull(key);

        var name = NameOf(address);
        return new KnownHosts([.. _lines.Select(line => line.Without(name)).OfType<Line>(), Line.Of([name], key)]);
    }

    /// <summary>The text of the file.</summary>
    public override string ToString()
    {
        return string.Concat(_lines.Select(line => line.Text + "\n"));
    }

    private static string NameOf(HostAddress address)
    {
        ArgumentNullException.ThrowIfNull(address);
        return NameOf(address.Host, address.Port);
    }

    /// <summary>OpenSSH leaves out the usual port. A name means the same in any case.</summary>
    [SuppressMessage("Globalization", "CA1308", Justification = "OpenSSH writes and compares the names in lower case.")]
    private static string NameOf(string host, int port)
    {
        host = host.ToLowerInvariant();
        return port == HostAddress.DefaultPort ? host : string.Create(CultureInfo.InvariantCulture, $"[{host}]:{port}");
    }

    private static Line ParseLine(string text, int number)
    {
        if (string.IsNullOrWhiteSpace(text) || text.TrimStart().StartsWith('#', StringComparison.Ordinal))
        {
            return new Line(text, [], null);
        }

        // Names, type, key, and perhaps a comment.
        var fields = text.Split([' ', '\t'], 4, StringSplitOptions.RemoveEmptyEntries);
        try
        {
            var key = HostKey.FromBytes(Convert.FromBase64String(fields[2]));
            if (key.Type == fields[1])
            {
                return new Line(text, [.. fields[0].Split(',').Select(ParseName)], key);
            }
        }
        catch (Exception error) when (error is FormatException or IndexOutOfRangeException)
        {
            // Refused below, with the number of the line.
        }

        throw new FormatException(string.Create(CultureInfo.InvariantCulture, $"Cannot use line {number} of the trusted hosts."));
    }

    private static string ParseName(string text)
    {
        var (host, port) = (text, HostAddress.DefaultPort);
        if (text.StartsWith('[', StringComparison.Ordinal))
        {
            var end = text.IndexOf("]:", StringComparison.Ordinal);
            if (end < 0 || !HostAddress.TryParsePort(text[(end + 2)..], out port))
            {
                throw new FormatException("The port is missing.");
            }

            host = text[1..end];
        }

        return HostAddress.IsHost(host) ? NameOf(host, port) : throw new FormatException("Not the name of one host.");
    }

    /// <param name="Text">The line as it stands in the file.</param>
    /// <param name="Names">The hosts it is about. None for a comment.</param>
    /// <param name="Key">The key they have. None for a comment.</param>
    private sealed record Line(string Text, IReadOnlyList<string> Names, HostKey? Key)
    {
        public static Line Of(IReadOnlyList<string> names, HostKey key)
        {
            return new Line($"{string.Join(',', names)} {key.Type} {key.Encoded}", names, key);
        }

        /// <summary>The line without a host. None when it was about that host only.</summary>
        public Line? Without(string name)
        {
            if (Key is null || !Names.Contains(name))
            {
                return this;
            }

            var others = Names.Where(other => other != name).ToList();
            return others.Count == 0 ? null : Of(others, Key);
        }
    }
}
