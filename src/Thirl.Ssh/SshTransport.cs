using System.Diagnostics.CodeAnalysis;
using System.Net.Sockets;
using System.Text.RegularExpressions;
using Renci.SshNet;
using Renci.SshNet.Common;
using Renci.SshNet.Messages.Transport;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>Reaches hosts over SSH. The only module that knows SSH.NET.</summary>
/// <param name="stepLimit">The time for each step of connecting: reaching the host, agreeing on keys, and each answer.</param>
/// <param name="agents">The SSH agents of this computer.</param>
/// <param name="heartBeat">How long a session is quiet before the host is asked if it is still there, and how long it has to answer.</param>
public sealed partial class SshTransport(TimeSpan stepLimit, TimeSpan heartBeat, SshAgents agents) : ISshTransport
{
    [SuppressMessage("Reliability", "CA2000", Justification = "The shell disposes the client, or this method does when there is none. The other source holds nothing to release.")]
    public async Task<IShell> OpenAsync(ConnectRequest request, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(request);

        var end = new ConnectionEnd();
        var progress = new SignInProgress(stepLimit, end, cancellationToken);
        using var key = request.Key is null ? null : new KeySignIn(request.Address.Username, progress, request.Key, agents, request.AllowsOlderAlgorithms, stepLimit);
        // The questions first, as OpenSSH does: a host with a one-time code can refuse every password alone.
        using var questions = new QuestionSignIn(request.Address.Username, progress, request.AskQuestionsAsync, request.Refused);
        using var password = new PasswordSignIn(request.Address.Username, progress, request.AskPasswordAsync, request.Refused);
        var connection = new ConnectionInfo(request.Address.Host, request.Address.Port, request.Address.Username, key is null ? [questions, password] : [key, questions, password])
        {
            Timeout = stepLimit,
        };
        Algorithms.Restrict(connection, request.PreferredKeyTypes, request.AllowsOlderAlgorithms);

        var client = new SshClient(connection);
        var refused = false;
        client.HostKeyReceived += (_, offer) =>
        {
            offer.CanTrust = !cancellationToken.IsCancellationRequested && request.AcceptHostKey(HostKey.FromBytes(offer.HostKey));
            refused = !offer.CanTrust;
        };
        client.ErrorOccurred += (_, error) => end.Report(error.Exception);

        // On a thread of its own, because SSH.NET blocks it once the host has answered.
        var opening = Task.Run(() => OpenShellAsync(client, request.Size, key, end, cancellationToken), CancellationToken.None);
        _ = opening.ContinueWith(_ => progress.Dispose(), TaskScheduler.Default);
        try
        {
            return await opening.WaitAsync(cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            // SSH.NET notices late, or connects after all. Whatever it does, nothing stays open.
            progress.HangUp();
            _ = opening.ContinueWith(
                async opened =>
                {
                    if (opened.IsCompletedSuccessfully)
                    {
                        await using var shell = await opened;
                    }

                    client.Dispose();
                },
                TaskScheduler.Default);
            throw;
        }
        catch (Exception error)
        {
            // Any exception, because SSH.NET passes on whatever a malformed answer of the host causes.
            client.Dispose();
            var reason = progress.ReasonOf(error);
            if (reason is EndReason.SignInFailed or EndReason.ClosedByHost)
            {
                // It hung up instead of saying no.
                key?.HungUp();
                request.Refused();
            }

            if (refused)
            {
                throw new HostKeyRefusedException("The host's key was not accepted.", error);
            }

            var endReason = reason ?? ReasonOf(error, connection);
            throw new TransportException("The host could not be reached or refused to sign in.", error)
            {
                Reason = endReason,
                SignInMethods = MethodsWantedIn(error),
                OlderAlgorithms = endReason == EndReason.NoSharedAlgorithm ? await FindOlderOnesAsync(request, cancellationToken) : null,
            };
        }
    }

    /// <summary>
    /// The older algorithms that a session would rely on if the user allowed them for the host. SSH.NET only tells the
    /// first thing that the two sides do not share, so this connects once more and offers them too. It refuses every
    /// key, so it never signs in.
    /// </summary>
    /// <returns>None when that would not help. Null when the host did not get that far this time.</returns>
    private async Task<IReadOnlyList<string>?> FindOlderOnesAsync(ConnectRequest request, CancellationToken cancellationToken)
    {
        return request.AllowsOlderAlgorithms
            ? []
            : await Task.Run(ConnectOnceMoreAsync, CancellationToken.None).WaitAsync(cancellationToken);

        async Task<IReadOnlyList<string>?> ConnectOnceMoreAsync()
        {
            var (host, port, username) = (request.Address.Host, request.Address.Port, request.Address.Username);
            using var none = new NoneAuthenticationMethod(username);
            var connection = new ConnectionInfo(host, port, username, none) { Timeout = stepLimit };
            Algorithms.Restrict(connection, request.PreferredKeyTypes, allowsOlder: true);
            using var client = new SshClient(connection);
            IReadOnlyList<string>? found = null;
            client.HostKeyReceived += (_, offer) =>
            {
                offer.CanTrust = false;
                // None when it is no longer the host that refused, for example another one behind the same address.
                found = Algorithms.OlderOnesOf(connection) is { Count: > 0 } names ? names : null;
            };
            // This always fails, because a refused key ends it as well.
            var connecting = client.ConnectAsync(cancellationToken);
            await connecting.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            if (found is not null || connecting.Exception?.InnerException is not { } error)
            {
                return found;
            }

            if (ReasonOf(error, connection) == EndReason.NoSharedAlgorithm)
            {
                return [];
            }

            await Console.Error.WriteLineAsync($"The older algorithms of a host could not be found: {error.GetType().Name}", CancellationToken.None);
            return null;
        }
    }

    private async Task<IShell> OpenShellAsync(SshClient client, TerminalSize size, KeySignIn? key, ConnectionEnd end, CancellationToken cancellationToken)
    {
        await client.ConnectAsync(cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();

        // Here as well as at sign-in, because a host can let the user in without one.
        var session = SshNetInternals.SessionOf(client);
        end.Follow(session);
        var stream = client.CreateShellStream(TerminalType.Name, (uint)size.Columns, (uint)size.Rows, 0, 0, SshShell.StreamBufferSize);

        // SSH.NET would call a paste that the host is slow to read a failure. The heartbeat tells from now
        // on whether the host is still there.
        client.ConnectionInfo.Timeout = Timeout.InfiniteTimeSpan;
        return new SshShell(client, stream, ProtectionOf(client.ConnectionInfo, key), end, new HeartBeat(session, heartBeat));
    }

    private static Protection.Encrypted ProtectionOf(ConnectionInfo connection, KeySignIn? key)
    {
        string[] signIn = key?.HasUsedSha1 == true ? [Algorithms.RsaWithSha1] : [];
        return new Protection.Encrypted(Algorithms.KeyExchangeOf(connection), [.. Algorithms.OlderOnesOf(connection).Union(signIn)]);
    }

    private static EndReason ReasonOf(Exception error, ConnectionInfo connection)
    {
        return error switch
        {
            TransportException { Reason: var reason } => reason,
            SocketException { SocketErrorCode: var code } => NetworkError.ReasonOf(code),
            SshOperationTimeoutException or OperationCanceledException => EndReason.NoAnswer,
            SshAuthenticationException => MethodsWantedIn(error).Count > 0 ? EndReason.NoSupportedSignIn : EndReason.SignInFailed,

            // Compression is the last thing the two sides agree on, so without it they did not agree.
            SshConnectionException { DisconnectReason: DisconnectReason.KeyExchangeFailed }
                when connection.CurrentServerCompressionAlgorithm is null or "" => EndReason.NoSharedAlgorithm,
            _ => EndReason.Failed,
        };
    }

    /// <summary>
    /// The ways to sign in that the host allows, when Thirl supports none of them. SSH.NET has them only in
    /// the words of its error.
    /// </summary>
    private static IReadOnlyList<string> MethodsWantedIn(Exception error)
    {
        var match = error is SshAuthenticationException ? NoSuitableMethod().Match(error.Message) : Match.Empty;
        return match.Success ? [.. match.Groups[1].Value.Split(',').Where(method => method.Length is > 0 and <= 64).Take(10)] : [];
    }

    // Only the characters that SSH allows in a name, so that a host cannot send words to the user this way.
    [GeneratedRegex(@"^No suitable authentication method found to complete authentication \(([A-Za-z0-9@._,-]+)\)\.$")]
    private static partial Regex NoSuitableMethod();
}
