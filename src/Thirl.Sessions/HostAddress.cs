using System.Diagnostics.CodeAnalysis;
using System.Globalization;

namespace Thirl.Sessions;

/// <summary>Where to connect, and as whom.</summary>
public sealed record HostAddress
{
    public const int DefaultPort = 22;

    private const int MaxLength = 512;

    private HostAddress(string username, string host, int port)
    {
        Username = username;
        Host = host;
        Port = port;
    }

    public string Username { get; }

    public string Host { get; }

    public int Port { get; }

    /// <summary>Reads an address such as <c>deploy@web-01</c> or <c>deploy@web-01:2222</c>.</summary>
    public static bool TryParse(string text, [NotNullWhen(true)] out HostAddress? address)
    {
        ArgumentNullException.ThrowIfNull(text);

        address = null;
        text = text.Trim();

        // A username can hold an @, as in user@domain@host. A host name cannot.
        var at = text.LastIndexOf('@', StringComparison.Ordinal);
        if (text.Length > MaxLength || at <= 0 || text.Any(IsSpaceOrControl))
        {
            return false;
        }

        var parts = text[(at + 1)..].Split(':');
        var port = DefaultPort;
        if (parts.Length > 2 || (parts.Length == 2 && !TryParsePort(parts[1], out port)))
        {
            return false;
        }

        if (!IsHost(parts[0]))
        {
            return false;
        }

        address = new HostAddress(text[..at], parts[0], port);
        return true;
    }

    /// <summary>Whether a text is the name or the address of one host.</summary>
    internal static bool IsHost(string text)
    {
        return Uri.CheckHostName(text) is UriHostNameType.Dns or UriHostNameType.IPv4;
    }

    internal static bool TryParsePort(string text, out int port)
    {
        return int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out port) && port is >= 1 and <= 65535;
    }

    private static bool IsSpaceOrControl(char character)
    {
        return char.IsWhiteSpace(character) || char.IsControl(character);
    }
}
