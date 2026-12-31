using System.Diagnostics.CodeAnalysis;
using System.Globalization;
using System.Net;
using System.Net.Sockets;

namespace Thirl.Sessions;

/// <summary>What is wrong with an address that the user typed.</summary>
public enum AddressProblem
{
    /// <summary>The host is missing, or cannot be a name, an IPv4 or an IPv6 address.</summary>
    InvalidHost,

    InvalidPort,

    InvalidUsername,

    /// <summary>The rest is right.</summary>
    MissingUsername,

    /// <summary>It has a username, where the kind of session knows none.</summary>
    UnexpectedUsername,

    /// <summary>It cannot be the name of a serial port.</summary>
    InvalidSerialPort,

    /// <summary>The username has a colon, so a password can follow it. Only a host that is saved may not have one.</summary>
    PasswordInAddress,
}

/// <summary>Where to connect, and as whom.</summary>
public sealed record HostAddress
{
    public const int DefaultPort = 22;

    private const int MaxUsername = 255;

    /// <summary>The longest name that DNS allows.</summary>
    private const int MaxHost = 253;

    private static readonly IdnMapping _idn = new() { UseStd3AsciiRules = false };

    private HostAddress(string username, string host, int port)
    {
        Username = username;
        Host = host;
        Port = port;
    }

    public string Username { get; }

    /// <summary>A name in the form that DNS uses, or an address in its usual form. In lower case.</summary>
    public string Host { get; }

    public int Port { get; }

    public HostPlace Place => new(Host, Port);

    /// <summary>
    /// Reads an address such as <c>deploy@web-01</c>, <c>deploy@web-01:2222</c>, <c>deploy@::1</c> or
    /// <c>deploy@[::1]:2222</c>.
    /// </summary>
    /// <returns>What is wrong with it, or null when nothing is.</returns>
    public static AddressProblem? Parse(string text, out HostAddress? address)
    {
        ArgumentNullException.ThrowIfNull(text);

        address = null;
        text = text.Trim();

        // A username can hold an @, as in user@domain@host. A host cannot.
        // A slash is the sign of a link, such as ssh://deploy@web-01 or ssh://web-01.
        var at = text.LastIndexOf('@', StringComparison.Ordinal);
        if (ParseHostAndPort(text[(at + 1)..], DefaultPort, out var host, out var port) is { } problem)
        {
            return problem;
        }

        if (at < 0)
        {
            return AddressProblem.MissingUsername;
        }

        var username = text[..at];
        if (username.Length is 0 or > MaxUsername || username.Any(character => char.IsWhiteSpace(character) || char.IsControl(character) || character == '/'))
        {
            return AddressProblem.InvalidUsername;
        }

        address = new HostAddress(username, host, port);
        return null;
    }

    /// <summary>Reads what comes after the username.</summary>
    /// <returns>What is wrong with it, or null when nothing is.</returns>
    internal static AddressProblem? ParseHostAndPort(string text, int defaultPort, out string host, out int port)
    {
        port = defaultPort;
        host = "";
        if (!TrySplitPort(text, out var hostText, out var portText)
            || !TryParseHost(hostText, out var parsed)
            || portText?.Contains('/', StringComparison.Ordinal) == true)
        {
            return AddressProblem.InvalidHost;
        }

        host = parsed;
        return portText is null || TryParsePort(portText, out port) ? null : AddressProblem.InvalidPort;
    }

    /// <summary>Reads the name or the address of one host, and puts it in its usual form.</summary>
    internal static bool TryParseHost(string text, [NotNullWhen(true)] out string? host)
    {
        host = text.Contains(':', StringComparison.Ordinal) ? ParseIpv6(text) : ParseName(text);
        return host is not null;
    }

    internal static bool TryParsePort(string text, out int port)
    {
        return int.TryParse(text, NumberStyles.None, CultureInfo.InvariantCulture, out port) && port is >= 1 and <= 65535;
    }

    /// <summary>Takes the port off. An IPv6 address needs brackets to have one, because it has colons itself.</summary>
    private static bool TrySplitPort(string text, out string host, out string? port)
    {
        port = null;
        host = text;
        if (text.StartsWith('[', StringComparison.Ordinal))
        {
            var end = text.IndexOf(']', StringComparison.Ordinal);
            if (end < 0 || !text.Contains(':', StringComparison.Ordinal))
            {
                return false;
            }

            host = text[1..end];
            var rest = text[(end + 1)..];
            port = rest.Length == 0 ? null : rest[1..];
            return host.Contains(':', StringComparison.Ordinal) && (rest.Length == 0 || rest[0] == ':');
        }

        var colon = text.IndexOf(':', StringComparison.Ordinal);
        if (colon >= 0 && colon == text.LastIndexOf(':', StringComparison.Ordinal))
        {
            (host, port) = (text[..colon], text[(colon + 1)..]);
        }

        return true;
    }

    private static string? ParseIpv6(string text)
    {
        // The part after % names a network interface of this computer.
        var parts = text.Split('%', 2);
        if (parts[0].Contains('[', StringComparison.Ordinal)
            || !IPAddress.TryParse(parts[0], out var address)
            || address.AddressFamily != AddressFamily.InterNetworkV6)
        {
            return null;
        }

        if (parts.Length == 1)
        {
            // An IPv4 address in the form of IPv6 is the same host, so it needs the same trusted key.
            return (address.IsIPv4MappedToIPv6 ? address.MapToIPv4() : address).ToString();
        }

        var isInterface = parts[1].Length > 0 && parts[1].All(character => char.IsAsciiLetterOrDigit(character) || character is '-' or '_' or '.');
        return isInterface ? $"{address}%{parts[1]}" : null;
    }

    [SuppressMessage("Globalization", "CA1308", Justification = "Names and OpenSSH's known_hosts use lower case.")]
    private static string? ParseName(string text)
    {
        // A dot at the end is the root of DNS, so the host is the same with and without it.
        text = text.EndsWith('.', StringComparison.Ordinal) ? text[..^1] : text;
        if (text.Length is 0 or > MaxHost)
        {
            return null;
        }

        string name;
        try
        {
            name = _idn.GetAscii(text).ToLowerInvariant();
        }
        catch (ArgumentException)
        {
            return null;
        }

        // A name whose last part is a number is an IPv4 address, or a mistake in one.
        var isNumeric = name.Split('.')[^1].All(char.IsAsciiDigit);
        var isValid = isNumeric ? IsIpv4(name) : Uri.CheckHostName(name) == UriHostNameType.Dns;
        return isValid ? name : null;
    }

    /// <summary>Four numbers. A leading zero is refused, because some programs then read an octal number.</summary>
    private static bool IsIpv4(string text)
    {
        return IPAddress.TryParse(text, out var address) && address.ToString() == text;
    }
}
