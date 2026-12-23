namespace Thirl.Sessions;

/// <summary>Connects a session to a serial port. Only the user knows when a device is back, so it never tries again by itself.</summary>
internal sealed class SerialLink(Session session, ISerialTransport transport, SerialAddress address) : ILink
{
    public async Task<IShell> ConnectAsync(CancellationToken cancellationToken)
    {
        session.Change(new SessionStatus.Connecting());
        return await transport.OpenAsync(address, cancellationToken);
    }

    public Task<IShell> ReconnectAsync(CancellationToken cancellationToken)
    {
        throw new InvalidOperationException("A serial session never drops.");
    }

    public bool IsDrop(EndReason reason)
    {
        return false;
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
