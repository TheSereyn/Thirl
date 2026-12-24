namespace Thirl.Sessions;

/// <summary>Reaches devices on the serial ports of this computer.</summary>
public interface ISerialTransport
{
    /// <summary>Opens a port for Thirl alone.</summary>
    /// <exception cref="TransportException">The port cannot be opened.</exception>
    Task<ISerialShell> OpenAsync(SerialAddress address, CancellationToken cancellationToken);
}

/// <summary>What a session has once its serial port is open.</summary>
public interface ISerialShell : IShell
{
    /// <summary>How the control lines were when the port was opened. Null when it has none.</summary>
    ControlLines? ControlLines { get; }

    /// <summary>
    /// Sends input, and completes when it has left this computer. When cancelled, what has not left never will.
    /// </summary>
    /// <exception cref="WrongStateException">The port did not take it.</exception>
    Task SendOutAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken);

    /// <summary>Only for a line that <see cref="ControlLines"/> has.</summary>
    /// <exception cref="WrongStateException">The port did not take it.</exception>
    Task SetControlLineAsync(ControlLine line, bool isOn, CancellationToken cancellationToken);
}

/// <summary>A signal to the device on a wire of its own.</summary>
public enum ControlLine
{
    Dtr,
    Rts,
}

/// <param name="Dtr">Whether DTR is on.</param>
/// <param name="Rts">Whether RTS is on. Null while flow control uses it.</param>
public sealed record ControlLines(bool Dtr, bool? Rts);
