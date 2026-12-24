namespace Thirl.Sessions;

/// <summary>Connects a session to a serial port. Only the user knows when a device is back, so it never tries again by itself.</summary>
/// <param name="session">The session.</param>
/// <param name="transport">Opens the port.</param>
/// <param name="address">The port.</param>
/// <param name="time">The clock for a paste.</param>
/// <param name="onPaste">Gets how far a paste is, and null at its end.</param>
internal sealed class SerialLink(Session session, ISerialTransport transport, SerialAddress address, TimeProvider time, Action<PasteProgress?> onPaste) : ILink
{
    public async Task<IShell> ConnectAsync(CancellationToken cancellationToken)
    {
        session.Change(new SessionStatus.Connecting());
        return new PacedShell(await transport.OpenAsync(address, cancellationToken), address.Line.PasteWait, time, onPaste);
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
