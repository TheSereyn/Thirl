namespace Thirl.Sessions;

/// <summary>Where to connect over Telnet. It names no user, because Telnet does not know who signs in.</summary>
public sealed record TelnetAddress
{
    public const int DefaultPort = 23;

    private TelnetAddress(string host, int port)
    {
        Host = host;
        Port = port;
    }

    /// <summary>In the same form as <see cref="HostAddress.Host"/>.</summary>
    public string Host { get; }

    public int Port { get; }

    /// <summary>Reads an address such as <c>console-01</c>, <c>console-01:2001</c> or <c>[::1]:2001</c>.</summary>
    /// <returns>What is wrong with it, or null when nothing is.</returns>
    public static AddressProblem? Parse(string text, out TelnetAddress? address)
    {
        ArgumentNullException.ThrowIfNull(text);

        address = null;
        text = text.Trim();
        if (text.Contains('@', StringComparison.Ordinal))
        {
            return AddressProblem.UnexpectedUsername;
        }

        var problem = HostAddress.ParseHostAndPort(text, DefaultPort, out var host, out var port);
        address = problem is null ? new TelnetAddress(host, port) : null;
        return problem;
    }
}
