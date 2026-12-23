using System.Diagnostics.CodeAnalysis;
using System.Net.Sockets;
using Renci.SshNet;
using Renci.SshNet.Common;
using Renci.SshNet.Messages.Transport;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>Reaches hosts over SSH. The only module that knows SSH.NET.</summary>
/// <param name="stepLimit">The time for each step of connecting: reaching the host, agreeing on keys, and each answer.</param>
public sealed class SshTransport(TimeSpan stepLimit) : ITransport
{
    private const string TerminalType = "xterm-256color";

    private readonly TimeSpan _stepLimit = stepLimit;

    [SuppressMessage("Reliability", "CA2000", Justification = "The shell disposes the client, or this method does when there is none. The other source holds nothing to release.")]
    public async Task<IShell> OpenAsync(ConnectRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        // Cancelled when the connection is lost. Never disposed, because SSH.NET can report that at any time.
        var lost = new CancellationTokenSource();
        // Ends the question to the user when the host stops waiting for the answer.
        using var asking = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, lost.Token);
        using var password = new PasswordQuestion(
            request.Address.Username,
            () => WaitForAnswer(request.AskPasswordAsync(asking.Token)),
            lost.Cancel);
        var connection = new ConnectionInfo(request.Address.Host, request.Address.Port, request.Address.Username, password)
        {
            Timeout = _stepLimit,
        };
        Algorithms.Restrict(connection, request.PreferredKeyTypes);

        var client = new SshClient(connection);
        var refused = false;
        client.HostKeyReceived += (_, offer) =>
        {
            offer.CanTrust = request.AcceptHostKey(HostKey.FromBytes(offer.HostKey));
            refused = !offer.CanTrust;
        };
        client.ErrorOccurred += (_, _) => lost.Cancel();

        // On a thread of its own, because SSH.NET blocks it once the host has answered.
        var opening = Task.Run(() => OpenShellAsync(client, request.Size, lost.Token, cancellationToken), CancellationToken.None);
        try
        {
            return await opening.WaitAsync(cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // SSH.NET notices late, or connects after all. Whatever it does, nothing stays open. The
            // question is cancelled here, because leaving this method can come before the link does it.
            await asking.CancelAsync();
            _ = opening.ContinueWith(_ => client.Dispose(), TaskScheduler.Default);
            throw;
        }
        catch (Exception error)
        {
            // Any exception, because SSH.NET passes on whatever a malformed answer of the host causes.
            client.Dispose();
            throw refused
                ? new HostKeyRefusedException("The host's key was not accepted.", error)
                : new TransportException("The host could not be reached or refused to sign in.", error) { Reason = ReasonOf(error, connection) };
        }
    }

    private static async Task<IShell> OpenShellAsync(SshClient client, TerminalSize size, CancellationToken lost, CancellationToken cancellationToken)
    {
        await client.ConnectAsync(cancellationToken);
        var stream = client.CreateShellStream(TerminalType, (uint)size.Columns, (uint)size.Rows, 0, 0, SshShell.StreamBufferSize);
        return new SshShell(client, stream, lost);
    }

    private static EndReason ReasonOf(Exception error, ConnectionInfo connection)
    {
        return error switch
        {
            SocketException { SocketErrorCode: SocketError.HostNotFound or SocketError.NoData or SocketError.TryAgain } => EndReason.NameNotFound,
            SocketException { SocketErrorCode: SocketError.ConnectionRefused } => EndReason.Refused,
            SocketException { SocketErrorCode: SocketError.TimedOut or SocketError.HostUnreachable or SocketError.NetworkUnreachable } => EndReason.NoAnswer,
            SshOperationTimeoutException or OperationCanceledException => EndReason.NoAnswer,
            SshAuthenticationException => EndReason.SignInFailed,

            // Compression is the last thing the two sides agree on, so without it they did not agree.
            SshConnectionException { DisconnectReason: DisconnectReason.KeyExchangeFailed }
                when connection.CurrentServerCompressionAlgorithm is null or "" => EndReason.NoSharedAlgorithm,
            _ => EndReason.Failed,
        };
    }

    /// <summary>SSH.NET signs in with blocking calls, so this is the one place that waits for the user on a thread.</summary>
    private static string WaitForAnswer(Task<string> answer)
    {
        return answer.GetAwaiter().GetResult();
    }
}
