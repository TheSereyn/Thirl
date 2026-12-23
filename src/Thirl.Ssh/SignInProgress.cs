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
    private readonly ConnectionEnd _end;
    private readonly Timer _limit;
    private readonly Lock _lock = new();
    private Session? _session;
    private Action? _stopAsking;
    private Turn _turn;
    private long _deadline;
    private bool _timedOut;

    /// <param name="stepLimit">The time that the host has for each verdict.</param>
    /// <param name="end">Tells when the connection has ended.</param>
    /// <param name="cancellationToken">Cancelled when the user gives up.</param>
    public SignInProgress(TimeSpan stepLimit, ConnectionEnd end, CancellationToken cancellationToken)
    {
        _stepLimit = stepLimit;
        _end = end;
        _cancellationToken = cancellationToken;
        _limit = new Timer(_ => GiveUp());
    }

    private enum Turn
    {
        Nobody,
        User,
        Host,
    }

    /// <summary>Starts to follow a session.</summary>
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

        _end.Follow(session);
    }

    /// <summary>
    /// Asks the user, until the host stops waiting for the answer. SSH.NET signs in with blocking calls, so
    /// this is the one place that waits for the user on a thread.
    /// </summary>
    public T Ask<T>(Func<CancellationToken, Task<T>> ask)
    {
        using var asking = CancellationTokenSource.CreateLinkedTokenSource(_cancellationToken, _end.Token);
        lock (_lock)
        {
            if (_stopAsking is not null)
            {
                throw new SshAuthenticationException("The host asked again before it had an answer.");
            }

            _stopAsking = asking.Cancel;
            Give(Turn.User);
        }

        try
        {
            var answer = ask(asking.Token).GetAwaiter().GetResult();
            Give(Turn.Host);
            return answer;
        }
        finally
        {
            lock (_lock)
            {
                _stopAsking = null;
            }
        }
    }

    /// <summary>The host has to act now.</summary>
    public void AwaitVerdict()
    {
        Give(Turn.Host);
    }

    /// <summary>The host has said yes or no. A host can do that without waiting for an answer.</summary>
    public void Decided()
    {
        lock (_lock)
        {
            Give(Turn.Nobody);
            _stopAsking?.Invoke();
        }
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
                (Turn.User, not SshConnectionException) => _end.Reason,

                // A host that allows no more attempts says goodbye, instead of saying that the answer is wrong.
                (Turn.Host, SshConnectionException { DisconnectReason: not (DisconnectReason.None or DisconnectReason.ConnectionLost) }) => EndReason.SignInFailed,
                (Turn.User or Turn.Host, SshConnectionException) => _end.ReasonOf(error),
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
            _deadline = Environment.TickCount64 + (long)_stepLimit.TotalMilliseconds;
            _limit.Change(turn == Turn.Host ? _stepLimit : Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
        }
    }

    private void GiveUp()
    {
        lock (_lock)
        {
            // The timer can fire just as the turn changes. Clocks differ a little, hence the margin.
            if (_turn != Turn.Host || Environment.TickCount64 < _deadline - 100)
            {
                return;
            }

            _timedOut = true;
        }

        HangUp();
    }
}
