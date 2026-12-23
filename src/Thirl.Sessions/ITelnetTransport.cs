namespace Thirl.Sessions;

/// <summary>Reaches hosts over Telnet.</summary>
public interface ITelnetTransport
{
    /// <exception cref="TransportException">The connection failed.</exception>
    Task<IShell> OpenAsync(TelnetAddress address, TerminalSize size, CancellationToken cancellationToken);
}
