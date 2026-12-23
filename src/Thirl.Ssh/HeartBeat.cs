using System.Net.Sockets;
using Renci.SshNet;
using Renci.SshNet.Common;

namespace Thirl.Ssh;

/// <summary>
/// Notices a host that has silently gone. SSH.NET's own keep-alive only sends, and asks for no answer, so
/// it cannot tell. This asks the host a question while the session is quiet, and every SSH server has to
/// answer it, also when it does not know the question.
/// </summary>
internal sealed class HeartBeat
{
    /// <summary>What OpenSSH asks too.</summary>
    private static readonly byte[] _question = [.. "keepalive@openssh.com"u8];

    private readonly Session _session;
    private readonly TimeSpan _interval;
    private volatile bool _heard;

    /// <param name="session">The connection to watch.</param>
    /// <param name="interval">How long a session is quiet before the host is asked, and how long the host has to answer.</param>
    public HeartBeat(Session session, TimeSpan interval)
    {
        _session = session;
        _interval = interval;
        session.RequestSuccessReceived += (_, _) => Hear();
        session.RequestFailureReceived += (_, _) => Hear();
        // The host makes room for more input. During a large paste, its answer to us waits behind that.
        session.ChannelWindowAdjustReceived += (_, _) => Hear();
    }

    /// <summary>The host sent something.</summary>
    public void Hear()
    {
        _heard = true;
    }

    /// <summary>Watches until the host does not answer in time.</summary>
    /// <param name="isHeldUp">Whether we are not listening ourselves, because our output buffer is full.</param>
    /// <param name="cancellationToken">Ends the watch.</param>
    public async Task WaitForSilenceAsync(Func<bool> isHeldUp, CancellationToken cancellationToken)
    {
        while (true)
        {
            _heard = false;
            await Task.Delay(_interval, cancellationToken);
            if (_heard || isHeldUp())
            {
                continue;
            }

            // Not awaited, because sending waits as well when nothing leaves this computer any more.
            _ = Task.Run(Ask, cancellationToken);
            await Task.Delay(_interval, cancellationToken);
            if (!_heard && !isHeldUp())
            {
                return;
            }
        }
    }

    private void Ask()
    {
        try
        {
            SshNetInternals.SendRequest(_session, _question);
        }
        catch (Exception error) when (error is SshException or ObjectDisposedException or SocketException)
        {
            // The connection has just ended, and SSH.NET reports that itself.
        }
    }
}
