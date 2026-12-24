using System.IO.Ports;
using Thirl.Sessions;

namespace Thirl.Serial;

/// <summary>A device on an open serial port.</summary>
internal sealed class SerialShell : ISerialShell
{
    /// <summary>Long enough for every device. Linux has a length of its own.</summary>
    private static readonly TimeSpan _breakLength = TimeSpan.FromMilliseconds(250);

    /// <summary>How often to look whether all was sent. No system tells it.</summary>
    private static readonly TimeSpan _lookEvery = TimeSpan.FromMilliseconds(5);

    private readonly SerialPort _port;
    private readonly Stream _stream;
    private readonly OutputBuffer _output = new();
    private readonly SemaphoreSlim _writing = new(1);
    private readonly CancellationTokenSource _closing = new();
    private readonly TaskCompletionSource<EndReason> _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Task _receiving;
    private bool _disposed;

    /// <param name="port">The open port, which the shell disposes.</param>
    /// <param name="flowControl">What it was opened with.</param>
    public SerialShell(SerialPort port, FlowControl flowControl)
    {
        _port = port;
        _stream = port.BaseStream;
        ControlLines = ControlLinesOf(port, flowControl);
        _receiving = Task.Run(ReceiveAsync);
    }

    public Protection Protection { get; } = new Protection.LocalSerial();

    public bool CanBreak => true;

    public ControlLines? ControlLines { get; }

    public Task<EndReason> Ended => _ended.Task;

    public ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        return _output.ReadAsync(cancellationToken);
    }

    public Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        return SendInTurnAsync(stop => _stream.WriteAsync(input, stop).AsTask(), cancellationToken);
    }

    public Task SendOutAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        return SendInTurnAsync(
            async stop =>
            {
                // First what was sent before, because discarding would take that too.
                await UntilAllLeftAsync(stop);
                try
                {
                    // Windows cannot cancel this, but discarding ends it.
                    await _stream.WriteAsync(input, stop).AsTask().WaitAsync(stop);
                    await UntilAllLeftAsync(stop);
                }
                catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
                {
                    await DiscardOutputAsync();
                    throw;
                }
            },
            cancellationToken);
    }

    public Task SendBreakAsync(CancellationToken cancellationToken)
    {
        return InTurnAsync(
            async stop =>
            {
                // Linux waits here until the device took all that was sent before.
                await Task.Run(() => _port.BreakState = true, stop);
                try
                {
                    if (OperatingSystem.IsWindows())
                    {
                        await Task.Delay(_breakLength, stop);
                    }
                }
                finally
                {
                    _port.BreakState = false;
                }
            },
            cancellationToken);
    }

    public async Task SetControlLineAsync(ControlLine line, bool isOn, CancellationToken cancellationToken)
    {
        try
        {
            // Not in turn, because these lines can be what the device waits for.
            await Task.Run(
                () =>
                {
                    if (line == ControlLine.Dtr)
                    {
                        _port.DtrEnable = isOn;
                    }
                    else
                    {
                        _port.RtsEnable = isOn;
                    }
                },
                cancellationToken);
        }
        catch (Exception error) when (IsEnd(error) && !cancellationToken.IsCancellationRequested)
        {
            throw new WrongStateException("The port did not switch the line.", error);
        }
    }

    /// <summary>Nothing, because no device can hear of it.</summary>
    public void Resize(TerminalSize size)
    {
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        await EndAsync(EndReason.ClosedByUser);
        await Task.Run(ClosePort);
        await _receiving;
        _port.Dispose();
        _closing.Dispose();
        _writing.Dispose();
    }

    private async Task UntilAllLeftAsync(CancellationToken cancellationToken)
    {
        while (_port.BytesToWrite > 0)
        {
            await Task.Delay(_lookEvery, cancellationToken);
        }
    }

    private async Task DiscardOutputAsync()
    {
        try
        {
            _port.DiscardOutBuffer();
        }
        catch (Exception error) when (IsEnd(error))
        {
            await EndAsync(EndReason.DeviceRemoved);
        }
    }

    /// <summary>Sends something in turn, and ends the session when the port has gone.</summary>
    private Task SendInTurnAsync(Func<CancellationToken, Task> send, CancellationToken cancellationToken)
    {
        return InTurnAsync(
            async stop =>
            {
                try
                {
                    await send(stop);
                }
                catch (Exception error) when (IsEnd(error) && !stop.IsCancellationRequested)
                {
                    // Reading does not notice it, while it waits for room for the output.
                    await EndAsync(EndReason.DeviceRemoved);
                    throw;
                }
            },
            cancellationToken);
    }

    /// <summary>Does one thing after another, in the order in which they were asked for.</summary>
    /// <exception cref="WrongStateException">The port has gone, or cannot do this.</exception>
    private async Task InTurnAsync(Func<CancellationToken, Task> act, CancellationToken cancellationToken)
    {
        try
        {
            // Once the port has gone, .NET leaves some of what is still to be sent without an answer.
            using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _closing.Token);
            await _writing.WaitAsync(stop.Token);
            try
            {
                await act(stop.Token);
            }
            finally
            {
                _writing.Release();
            }
        }
        catch (Exception error) when (IsEnd(error) && !cancellationToken.IsCancellationRequested)
        {
            throw new WrongStateException("The port did not take it.", error);
        }
    }

    /// <summary>Reads only while there is room for the output. The system drops what it cannot hold.</summary>
    private async Task ReceiveAsync()
    {
        var received = new byte[16 * 1024];
        try
        {
            while (true)
            {
                var length = await _stream.ReadAsync(received, _closing.Token);
                await _output.WriteAsync(received.AsMemory(0, length), _closing.Token);
                if (length == 0)
                {
                    // Fails when the port has gone. If not, this keeps the loop from running hot.
                    _ = _port.BytesToRead;
                    await Task.Delay(10, _closing.Token);
                }
            }
        }
        catch (Exception error) when (IsEnd(error))
        {
            // The port has gone, or the user ended the session.
        }

        await EndAsync(EndReason.DeviceRemoved);
    }

    private void ClosePort()
    {
        try
        {
            // Otherwise closing waits until a device that takes nothing has taken all.
            _port.DiscardOutBuffer();
            _port.DiscardInBuffer();
        }
        catch (Exception error) when (IsEnd(error))
        {
            // The port has gone.
        }

        try
        {
            // Not the port itself, which first waits for what is still to be sent. Once the device has gone,
            // that can stay there for ever.
            _stream.Dispose();
        }
        catch (Exception error) when (IsEnd(error))
        {
            // Windows complains about a port that has gone, and closes it all the same.
        }
    }

    /// <summary>How the lines are now. Null for a virtual port, which has none.</summary>
    private static ControlLines? ControlLinesOf(SerialPort port, FlowControl flowControl)
    {
        try
        {
            return new ControlLines(port.DtrEnable, flowControl == FlowControl.RtsCts ? null : port.RtsEnable);
        }
        catch (Exception error) when (IsEnd(error))
        {
            return null;
        }
    }

    private static bool IsEnd(Exception error)
    {
        return error is IOException or UnauthorizedAccessException or InvalidOperationException or OperationCanceledException;
    }

    private Task EndAsync(EndReason reason)
    {
        _output.Complete();
        _ended.TrySetResult(reason);
        return _closing.CancelAsync();
    }
}
