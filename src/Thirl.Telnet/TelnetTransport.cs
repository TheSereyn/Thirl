using System.Net.Sockets;
using Thirl.Sessions;

namespace Thirl.Telnet;

/// <summary>Reaches hosts over Telnet, with a client of our own.</summary>
/// <param name="stepLimit">The time to reach the host.</param>
/// <param name="heartBeat">How long a session is quiet before the host is asked if it is still there. A host that has gone is noticed after two to three times this.</param>
public sealed class TelnetTransport(TimeSpan stepLimit, TimeSpan heartBeat) : ITelnetTransport
{
    public async Task<IShell> OpenAsync(TelnetAddress address, TerminalSize size, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(address);

        // Not disposed by a using, because the shell takes it.
        var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(stepLimit);
        try
        {
            KeepAlive.Start(socket, heartBeat);
            await socket.ConnectAsync(address.Host, address.Port, limit.Token);
            return new TelnetShell(socket, size, heartBeat);
        }
        catch (Exception error)
        {
            socket.Dispose();
            throw error switch
            {
                OperationCanceledException when !cancellationToken.IsCancellationRequested =>
                    new TransportException("The host did not answer in time.", error) { Reason = EndReason.NoAnswer },
                SocketException { SocketErrorCode: var code } =>
                    new TransportException("The host could not be reached.", error) { Reason = NetworkError.ReasonOf(code) },
                _ => error,
            };
        }
    }
}
