namespace Thirl.Sessions;

/// <summary>Which serial port to open, and how to talk to the device on it.</summary>
public sealed record SerialAddress
{
    private const int MaxPort = 256;

    private SerialAddress(string port, LineSettings line)
    {
        Port = port;
        Line = line;
    }

    /// <summary>The name of the port, such as <c>COM3</c>, <c>/dev/ttyUSB0</c> or <c>ttyUSB0</c>.</summary>
    public string Port { get; }

    public LineSettings Line { get; }

    /// <returns>What is wrong with the name, or null when nothing is.</returns>
    public static AddressProblem? Parse(string port, LineSettings line, out SerialAddress? address)
    {
        ArgumentNullException.ThrowIfNull(port);
        ArgumentNullException.ThrowIfNull(line);

        port = port.Trim();
        var isValid = port.Length is > 0 and <= MaxPort && !port.Any(char.IsControl);
        address = isValid ? new SerialAddress(port, line) : null;
        return isValid ? null : AddressProblem.InvalidSerialPort;
    }
}

/// <summary>How a serial line is used. Both ends have to agree on all but the control lines and the wait.</summary>
public sealed record LineSettings
{
    /// <param name="baudRate">Any that the port can do.</param>
    /// <param name="dataBits">From 5 to 8.</param>
    /// <param name="parity">The bit that shows some errors.</param>
    /// <param name="stopBits">1 or 2.</param>
    /// <param name="flowControl">How each end asks the other to wait.</param>
    /// <param name="dtr">Whether DTR is on from the start.</param>
    /// <param name="rts">Whether RTS is on from the start. Without a meaning when flow control uses it.</param>
    /// <param name="pasteWait">The wait after each pasted line, up to 1 second.</param>
    /// <exception cref="ArgumentOutOfRangeException">A number is out of its range.</exception>
    public LineSettings(int baudRate, int dataBits, Parity parity, int stopBits, FlowControl flowControl, bool dtr, bool rts, TimeSpan pasteWait)
    {
        CheckPasteWait(pasteWait);
        ArgumentOutOfRangeException.ThrowIfNegativeOrZero(baudRate);
        ArgumentOutOfRangeException.ThrowIfLessThan(dataBits, 5);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(dataBits, 8);
        ArgumentOutOfRangeException.ThrowIfLessThan(stopBits, 1);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(stopBits, 2);
        BaudRate = baudRate;
        DataBits = dataBits;
        Parity = parity;
        StopBits = stopBits;
        FlowControl = flowControl;
        Dtr = dtr;
        Rts = rts;
        PasteWait = pasteWait;
    }

    public int BaudRate { get; }

    public int DataBits { get; }

    public Parity Parity { get; }

    public int StopBits { get; }

    public FlowControl FlowControl { get; }

    public bool Dtr { get; }

    public bool Rts { get; }

    /// <summary>The wait after each pasted line, for a device that cannot keep up.</summary>
    public TimeSpan PasteWait { get; }

    /// <exception cref="ArgumentOutOfRangeException">The wait is not from 0 to 1 second.</exception>
    internal static void CheckPasteWait(TimeSpan wait)
    {
        ArgumentOutOfRangeException.ThrowIfLessThan(wait, TimeSpan.Zero);
        ArgumentOutOfRangeException.ThrowIfGreaterThan(wait, TimeSpan.FromSeconds(1));
    }
}

/// <summary>Not mark and space, which .NET leaves out on Linux without a word.</summary>
public enum Parity
{
    None,
    Odd,
    Even,
}

public enum FlowControl
{
    None,

    /// <summary>With the lines RTS and CTS.</summary>
    RtsCts,

    /// <summary>With the characters XON and XOFF, which are Ctrl+Q and Ctrl+S.</summary>
    XonXoff,
}
