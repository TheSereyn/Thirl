using System.Diagnostics.CodeAnalysis;
using Renci.SshNet.Common;
using Renci.SshNet.Messages.Transport;
using Thirl.Sessions;
using Session = Renci.SshNet.Session;

namespace Thirl.Ssh;

/// <summary>
/// Whether a connection has ended by itself, and why. SSH.NET tells it in several ways, at any time and
/// on any thread. The first one counts.
/// </summary>
[SuppressMessage("Design", "CA1001", Justification = "SSH.NET can report the end at any time, also when nobody uses the connection any more. The source holds nothing to release.")]
internal sealed class ConnectionEnd
{
    private readonly CancellationTokenSource _ended = new();
    private readonly Lock _lock = new();
    private EndReason? _reason;

    /// <summary>Cancelled when the connection has ended.</summary>
    public CancellationToken Token => _ended.Token;

    /// <summary>Why it ended. Null while it has not.</summary>
    public EndReason? Reason
    {
        get
        {
            lock (_lock)
            {
                return _reason;
            }
        }
    }

    /// <summary>Listens to a session. Only the session tells that the host said goodbye.</summary>
    public void Follow(Session session)
    {
        session.Disconnected += (_, _) => Report(EndReason.ClosedByHost);
    }

    /// <summary>Why it ended, when an error can come before SSH.NET has told the end itself.</summary>
    public EndReason? ReasonOf(Exception error)
    {
        Report(error);
        return Reason;
    }

    /// <summary>The error with which SSH.NET ended the connection.</summary>
    public void Report(Exception error)
    {
        // Without a cause, the host closed the connection in the usual way, only without a goodbye.
        var isClosed = error is SshConnectionException { InnerException: null, DisconnectReason: DisconnectReason.ConnectionLost };
        Report(isClosed ? EndReason.ClosedByHost : EndReason.ConnectionLost);
    }

    public void Report(EndReason reason)
    {
        lock (_lock)
        {
            if (_reason is not null)
            {
                return;
            }

            _reason = reason;
        }

        _ended.Cancel();
    }
}
