namespace Thirl.Sessions;

/// <summary>Connects a session over Telnet, which knows no keys and no sign-in.</summary>
internal sealed class TelnetLink(Session session, ITelnetTransport transport, TelnetAddress address) : ILink
{
    public Task<IShell> ConnectAsync(CancellationToken cancellationToken)
    {
        session.Change(new SessionStatus.Connecting());
        return ReconnectAsync(cancellationToken);
    }

    public Task<IShell> ReconnectAsync(CancellationToken cancellationToken)
    {
        return transport.OpenAsync(address, session.Size, cancellationToken);
    }

    /// <summary>Not when the host closed the connection, because that is how a Telnet session ends.</summary>
    public bool IsDrop(EndReason reason)
    {
        return reason is EndReason.ConnectionLost;
    }

    public void StartReconnecting()
    {
    }

    public void AttemptFailed()
    {
    }

    public void Dispose()
    {
    }
}
