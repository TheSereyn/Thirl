using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;

namespace Thirl.Engine.Tests;

/// <summary>A device on a pseudo-terminal. It has no speed and no control lines, and is otherwise like one on a serial port.</summary>
internal sealed class TestDevice : IDisposable
{
    private const int ReadWrite = 2;
    private const int NoControllingTerminal = 0x100;

    /// <summary>Otherwise a program that another test starts meanwhile gets the device too, and holds on to it when it is unplugged.</summary>
    private const int CloseInOtherPrograms = 0x80000;

    private readonly SafeFileHandle _file;
    private readonly FileStream _device;

    public TestDevice()
    {
        var file = posix_openpt(ReadWrite | NoControllingTerminal | CloseInOtherPrograms);
        if (file < 0 || grantpt(file) != 0 || unlockpt(file) != 0)
        {
            throw new InvalidOperationException("There is no pseudo-terminal.");
        }

        var name = new byte[64];
        if (ptsname_r(file, name, name.Length) != 0)
        {
            throw new InvalidOperationException("The pseudo-terminal has no name.");
        }

        Port = System.Text.Encoding.UTF8.GetString(name.AsSpan(0, name.AsSpan().IndexOf((byte)0)));
        _file = new SafeFileHandle(file, ownsHandle: true);
        _device = new FileStream(_file, FileAccess.ReadWrite, bufferSize: 0);
    }

    /// <summary>The name of the port that leads to it.</summary>
    public string Port { get; }

    public Task SendAsync(ReadOnlyMemory<byte> output, CancellationToken cancellationToken)
    {
        return _device.WriteAsync(output, cancellationToken).AsTask();
    }

    /// <summary>The next bytes that Thirl sent, as many as asked for.</summary>
    public async Task<byte[]> ReadAsync(int count, CancellationToken cancellationToken)
    {
        var read = new byte[count];

        // Elsewhere, because a pseudo-terminal can only be read by a thread that waits.
        await Task.Run(() => _device.ReadExactly(read), cancellationToken).WaitAsync(TimeSpan.FromSeconds(20), cancellationToken);
        return read;
    }

    /// <summary>Pulls the plug.</summary>
    public void Unplug()
    {
        _device.Dispose();
        _file.Dispose();
    }

    public void Dispose()
    {
        Unplug();
    }

    [DllImport("libc", SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
    private static extern int posix_openpt(int flags);

    [DllImport("libc", SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
    private static extern int grantpt(int file);

    [DllImport("libc", SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
    private static extern int unlockpt(int file);

    [DllImport("libc", SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
    private static extern int ptsname_r(int file, byte[] name, nint length);
}
