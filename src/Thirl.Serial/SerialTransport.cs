using System.IO.Ports;
using Thirl.Sessions;

namespace Thirl.Serial;

/// <summary>Reaches devices on the serial ports of this computer, through System.IO.Ports.</summary>
public sealed class SerialTransport : ISerialTransport
{
    /// <summary>The numbers of Linux for why a port cannot be opened.</summary>
    private const int NotPermitted = 1;
    private const int NoSuchFile = 2;
    private const int NoSuchDeviceOrAddress = 6;
    private const int AccessDenied = 13;
    private const int Busy = 16;
    private const int NoSuchDevice = 19;
    private const int IsDirectory = 21;
    private const int NotATerminal = 25;

    /// <summary>The same of Windows, in the form that .NET gives them.</summary>
    private const int SharingViolation = unchecked((int)0x80070020);
    private const int InvalidParameter = unchecked((int)0x80070057);

    /// <summary>The names of the ports that this computer has, in the order that a person expects.</summary>
    public static IReadOnlyList<string> ListPorts()
    {
        return [.. SerialPort.GetPortNames().Distinct().OrderBy(name => name.Length).ThenBy(name => name, StringComparer.Ordinal)];
    }

    public async Task<ISerialShell> OpenAsync(SerialAddress address, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(address);

        // Some drivers take seconds, and none can be stopped.
        var opening = Task.Run(() => Open(address), CancellationToken.None);
        try
        {
            return await opening.WaitAsync(cancellationToken);
        }
        catch (OperationCanceledException)
        {
            _ = DisposeOnceOpenAsync(opening);
            throw;
        }
    }

    private static async Task DisposeOnceOpenAsync(Task<SerialShell> opening)
    {
        try
        {
            await (await opening).DisposeAsync();
        }
        catch (TransportException)
        {
            // Then there is nothing to close.
        }
    }

    private static SerialShell Open(SerialAddress address)
    {
        var name = OperatingSystem.IsWindows() || address.Port.Contains('/', StringComparison.Ordinal) ? address.Port : $"/dev/{address.Port}";
        var line = address.Line;
        try
        {
            try
            {
                return new SerialShell(OpenPort(name, line, line.Dtr, line.Rts), line.FlowControl);
            }
            catch (UnauthorizedAccessException error) when (OperatingSystem.IsLinux() && ReasonOf(error) == EndReason.Failed)
            {
                // The first time that a port refuses to open, .NET can lose the reason.
                return new SerialShell(OpenPort(name, line, line.Dtr, line.Rts), line.FlowControl);
            }
            catch (IOException) when (!OperatingSystem.IsWindows())
            {
                // A virtual port has no control lines. .NET overlooks that only when they are to be off.
                return new SerialShell(OpenPort(name, line, dtr: false, rts: false), line.FlowControl);
            }
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException or InvalidOperationException)
        {
            var reason = ReasonOf(error);
            throw new TransportException("The serial port could not be opened.", error)
            {
                Reason = reason,
                PortGroup = reason == EndReason.NoPermission ? PortAccess.Find(name) : null,
            };
        }
    }

    private static SerialPort OpenPort(string name, LineSettings line, bool dtr, bool rts)
    {
        var port = new SerialPort();
        try
        {
            port.PortName = name;
            port.BaudRate = line.BaudRate;
            port.DataBits = line.DataBits;
            port.Parity = line.Parity switch
            {
                Sessions.Parity.Odd => System.IO.Ports.Parity.Odd,
                Sessions.Parity.Even => System.IO.Ports.Parity.Even,
                _ => System.IO.Ports.Parity.None,
            };
            port.StopBits = line.StopBits == 2 ? StopBits.Two : StopBits.One;
            port.Handshake = line.FlowControl switch
            {
                FlowControl.RtsCts => Handshake.RequestToSend,
                FlowControl.XonXoff => Handshake.XOnXOff,
                _ => Handshake.None,
            };
            port.DtrEnable = dtr;
            if (line.FlowControl != FlowControl.RtsCts)
            {
                port.RtsEnable = rts;
            }

            port.Open();
            return port;
        }
        catch
        {
            port.Dispose();
            throw;
        }
    }

    private static EndReason ReasonOf(Exception error)
    {
        return error switch
        {
            // Windows says no more than this when another program has the port.
            UnauthorizedAccessException when OperatingSystem.IsWindows() => EndReason.PortInUse,
            UnauthorizedAccessException { InnerException: IOException inner } => inner.HResult switch
            {
                NoSuchFile or NoSuchDeviceOrAddress or NoSuchDevice or IsDirectory or NotATerminal => EndReason.PortNotFound,
                NotPermitted or AccessDenied => EndReason.NoPermission,
                Busy => EndReason.PortInUse,
                _ => EndReason.Failed,
            },
            FileNotFoundException or DirectoryNotFoundException => EndReason.PortNotFound,
            IOException { HResult: SharingViolation } => EndReason.PortInUse,
            IOException { HResult: InvalidParameter } => EndReason.SettingsRefused,

            // A name that is not of the form COM3.
            ArgumentException { ParamName: "portName" } => EndReason.PortNotFound,
            ArgumentException => EndReason.SettingsRefused,

            // Linux refuses to open a port in other ways, and overlooks the control lines the second time.
            IOException when !OperatingSystem.IsWindows() => EndReason.SettingsRefused,
            _ => EndReason.Failed,
        };
    }
}
