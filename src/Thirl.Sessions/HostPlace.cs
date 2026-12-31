using System.Globalization;

namespace Thirl.Sessions;

/// <summary>A host and its port, whoever signs in there.</summary>
/// <param name="Host">In the form of <see cref="HostAddress.Host"/>.</param>
/// <param name="Port">From 1 to 65535.</param>
public sealed record HostPlace(string Host, int Port)
{
    /// <summary>Reads an SSH address, with or without a username. Null when it is not valid.</summary>
    public static HostPlace? Of(string address)
    {
        ArgumentNullException.ThrowIfNull(address);
        address = address.Trim();
        var place = address[(address.LastIndexOf('@', StringComparison.Ordinal) + 1)..];
        return HostAddress.ParseHostAndPort(place, HostAddress.DefaultPort, out var host, out var port) is null ? new HostPlace(host, port) : null;
    }

    /// <summary>The one way to write it: always with the port, and with an IPv6 address in brackets.</summary>
    public override string ToString()
    {
        var host = Host.Contains(':', StringComparison.Ordinal) ? $"[{Host}]" : Host;
        return string.Create(CultureInfo.InvariantCulture, $"{host}:{Port}");
    }
}
