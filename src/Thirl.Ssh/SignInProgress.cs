using Renci.SshNet;
using Renci.SshNet.Common;
using Renci.SshNet.Messages.Transport;
using Thirl.Sessions;
using Session = Renci.SshNet.Session;

namespace Thirl.Ssh;

/// <summary>
/// Follows one sign-in, whatever method it uses: who has to act, and whether the host is still there. It
/// limits the time of the host, and never that of the user.
/// </summary>
internal sealed class SignInProgress : IDisposable
{
    private readonly TimeSpan _stepLimit;
    private readonly CancellationToken _cancellationToken;
    private readonly CancellationTokenSource _lost;
    private readonly Timer _limit;
    private readonly Lock _lock = new();
    private Session? _session;
    private Turn _turn;
    private bool _timedOut;

    /// <param name="stepLimit">The time that the host has for each verdict.</param>
    /// <param name="lost">Cancelled when the connection is lost.</param>
    /// <param name="cancellationToken">Cancelled when the user gives up.</param>
    public SignInProgress(TimeSpan stepLimit, CancellationTokenSource lost, CancellationToken cancellationToken)
    {
        _stepLimit = stepLimit;
        _lost = lost;
        _cancellationToken = cancellationToken;
        _limit = new Timer(_ => GiveUp());
    }

    private enum Turn
    {
        Nobody,
        User,
        Host,
    }

    /// <summary>Starts to follow a session. Only the session tells that the host said goodbye.</summary>
    public void Follow(Session session)
    {
        lock (_lock)
        {
            if (_session == session)
            {
                return;
            }

            _session = session;
        }

        session.Disconnected += (_, _) => _lost.Cancel();
    }

    /// <summary>
    /// Asks the user, until the host stops waiting for the answer. SSH.NET signs in with blocking calls, so
    /// this is the one place that waits for the user on a thread.
    /// </summary>
    public T Ask<T>(Func<CancellationToken, Task<T>> ask)
    {
        lock (_lock)
        {
            if (_turn == Turn.User)
            {
                throw new SshAuthenticationException("The host asked again before it had an answer.");
            }
        }

        Give(Turn.User);
        using var asking = CancellationTokenSource.CreateLinkedTokenSource(_cancellationToken, _lost.Token);
        var answer = ask(asking.Token).GetAwaiter().GetResult();
        Give(Turn.Host);
        return answer;
    }

    /// <summary>The host has to act now.</summary>
    public void AwaitVerdict()
    {
        Give(Turn.Host);
    }

    /// <summary>The host has said yes or no.</summary>
    public void Decided()
    {
        Give(Turn.Nobody);
    }

    /// <summary>Hangs up while signing in. SSH.NET itself waits for the host until the time is up.</summary>
    public void HangUp()
    {
        Session? session;
        lock (_lock)
        {
            session = _session;
        }

        try
        {
            session?.Disconnect();
        }
        catch (ObjectDisposedException)
        {
            // SSH.NET hung up at the same moment.
        }
    }

    /// <summary>Why the sign-in failed, when its progress tells more than the error does.</summary>
    public EndReason? ReasonOf(Exception error)
    {
        lock (_lock)
        {
            return (_turn, error) switch
            {
                _ when _timedOut => EndReason.NoAnswer,
                (Turn.User, SshConnectionException) => EndReason.ConnectionLost,
                (Turn.User, _) when _lost.IsCancellationRequested => EndReason.ConnectionLost,

                // A host that allows no more attempts says goodbye, instead of saying that the answer is wrong.
                (Turn.Host, SshConnectionException { DisconnectReason: not (DisconnectReason.None or DisconnectReason.ConnectionLost) }) => EndReason.SignInFailed,
                (Turn.Host, SshConnectionException) => EndReason.ConnectionLost,
                _ => null,
            };
        }
    }

    public void Dispose()
    {
        _limit.Dispose();
    }

    private void Give(Turn turn)
    {
        lock (_lock)
        {
            _turn = turn;
            _limit.Change(turn == Turn.Host ? _stepLimit : Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
        }
    }

    private void GiveUp()
    {
        lock (_lock)
        {
            if (_turn != Turn.Host)
            {
                return;
            }

            _timedOut = true;
        }

        HangUp();
    }
}
