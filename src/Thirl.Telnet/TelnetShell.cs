using System.Buffers;
using System.Net.Sockets;
using Thirl.Sessions;

namespace Thirl.Telnet;

/// <summary>What a host offers over one Telnet connection.</summary>
internal sealed class TelnetShell : IShell
{
    private readonly Socket _socket;
    private readonly TelnetReader _reader = new();
    private readonly LocalEcho _echo = new();
    private readonly OutputBuffer _output = new();
    private readonly SemaphoreSlim _writing = new(1);
    private readonly CancellationTokenSource _closing = new();
    private readonly TaskCompletionSource<EndReason> _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Task _receiving;
    private readonly Task _watching;
    private readonly Lock _sizing = new();
    private TerminalSize _size;
    private int _sendingSize;
    private bool _disposed;

    /// <param name="socket">The connection, which the shell disposes.</param>
    /// <param name="size">The size of the terminal, for a host that asks.</param>
    /// <param name="heartBeat">See <see cref="KeepAlive"/>.</param>
    public TelnetShell(Socket socket, TerminalSize size, TimeSpan heartBeat)
    {
        _socket = socket;
        _size = size;
        _receiving = Task.Run(ReceiveAsync);
        _watching = Task.Run(() => WatchAsync(heartBeat));
    }

    public Protection Protection { get; } = new Protection.NotEncrypted();

    public bool CanBreak => true;

    public Task<EndReason> Ended => _ended.Task;

    public ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        return _output.ReadAsync(cancellationToken);
    }

    public async Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        await SendAsync(
            async () =>
            {
                var hostEchoes = _reader.HostEchoes;
                if (!hostEchoes)
                {
                    await _output.WaitForRoomAsync(_closing.Token);
                    _output.Write(_echo.Show(input.Span).Span);
                }

                return TelnetWriter.Input(input.Span, _reader.SendsBinary, hostEchoes);
            },
            cancellationToken);
    }

    public Task SendBreakAsync(CancellationToken cancellationToken)
    {
        return SendAsync(() => Task.FromResult<ReadOnlyMemory<byte>>(TelnetWriter.Break.ToArray()), cancellationToken);
    }

    public void Resize(TerminalSize size)
    {
        lock (_sizing)
        {
            _size = size;
        }

        if (_reader.SendsSize)
        {
            _ = SendSizeAsync();
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        _output.Complete();
        _ended.TrySetResult(EndReason.ClosedByUser);
        await _closing.CancelAsync();
        _socket.Dispose();
        await _receiving;
        await _watching;
        _closing.Dispose();
        _writing.Dispose();
    }

    /// <summary>
    /// Sends one thing after another, in the order in which they were asked for. What to send is made in
    /// its turn, because the host can have agreed to something else by then.
    /// </summary>
    /// <exception cref="WrongStateException">The connection has ended.</exception>
    private async Task SendAsync(Func<Task<ReadOnlyMemory<byte>>> make, CancellationToken cancellationToken)
    {
        try
        {
            using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _closing.Token);
            await _writing.WaitAsync(stop.Token);
            try
            {
                var bytes = await make();
                while (!bytes.IsEmpty)
                {
                    // Not with the token of the caller, because half a command would spoil all that follows.
                    bytes = bytes[await _socket.SendAsync(bytes, _closing.Token)..];
                }
            }
            finally
            {
                _writing.Release();
            }
        }
        catch (Exception error) when (IsEnd(error) && !cancellationToken.IsCancellationRequested)
        {
            throw new WrongStateException("The connection has ended.", error);
        }
    }

    /// <summary>Tells the host the size of the terminal at the moment of sending. Many changes in a row make one message.</summary>
    private async Task SendSizeAsync()
    {
        if (Interlocked.Exchange(ref _sendingSize, 1) == 1)
        {
            return;
        }

        try
        {
            await SendAsync(
                () =>
                {
                    Volatile.Write(ref _sendingSize, 0);
                    lock (_sizing)
                    {
                        return Task.FromResult(TelnetWriter.Size(_size));
                    }
                },
                CancellationToken.None);
        }
        catch (WrongStateException)
        {
            // The size no longer matters.
        }
    }

    /// <summary>
    /// Reads from the host only while there is room for its output, and after it took the last answer. So a
    /// host that sends too much, or asks without listening, holds up only itself.
    /// </summary>
    private async Task ReceiveAsync()
    {
        var received = new byte[64 * 1024];
        var text = new ArrayBufferWriter<byte>(received.Length);
        var reason = EndReason.ConnectionLost;
        try
        {
            while (true)
            {
                await _output.WaitForRoomAsync(_closing.Token);
                var length = await _socket.ReceiveAsync(received, _closing.Token);
                if (length == 0)
                {
                    reason = EndReason.ClosedByHost;
                    break;
                }

                var toldSize = _reader.SendsSize;
                text.ResetWrittenCount();
                var replies = _reader.Read(received.AsSpan(0, length), text);
                _output.Write(text.WrittenSpan);
                if (!replies.IsEmpty)
                {
                    await SendAsync(() => Task.FromResult(replies), CancellationToken.None);
                }

                if (_reader.SendsSize && !toldSize)
                {
                    await SendSizeAsync();
                }
            }
        }
        catch (Exception error) when (IsEnd(error) || error is WrongStateException)
        {
            // The connection broke, or the user ended the session.
        }

        End(reason);
    }

    private async Task WatchAsync(TimeSpan heartBeat)
    {
        try
        {
            await KeepAlive.WaitForSilenceAsync(_socket, heartBeat, _closing.Token);
            End(EndReason.ConnectionLost);
        }
        catch (Exception error) when (IsEnd(error))
        {
            // The connection has ended in another way.
        }
    }

    private static bool IsEnd(Exception error)
    {
        return error is SocketException or ObjectDisposedException or OperationCanceledException;
    }

    private void End(EndReason reason)
    {
        _output.Complete();
        _ended.TrySetResult(reason);
    }
}
