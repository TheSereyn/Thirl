using System.Buffers;
using System.Net.Sockets;
using Thirl.Sessions;

namespace Thirl.Telnet;

/// <summary>What a host offers over one Telnet connection.</summary>
internal sealed class TelnetShell : IShell
{
    /// <summary>Far more answers than a host that listens has to wait for.</summary>
    private const int MaxReplies = 64 * 1024;

    private readonly Socket _socket;
    private readonly TelnetReader _reader = new();
    private readonly LocalEcho _echo = new();
    private readonly OutputBuffer _output = new();
    private readonly SemaphoreSlim _writing = new(1);
    private readonly CancellationTokenSource _closing = new();
    private readonly TaskCompletionSource<EndReason> _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly Task _receiving;
    private readonly Task _watching;
    private readonly Lock _owing = new();

    /// <summary>The answers that the host did not get yet.</summary>
    private readonly ArrayBufferWriter<byte> _replies = new();
    private TerminalSize _size;
    private bool _owesSize;
    private bool _isAnswering;
    private Task _answering = Task.CompletedTask;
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
                    await _output.WriteAsync(_echo.Show(input.Span), _closing.Token);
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
        lock (_owing)
        {
            _size = size;
            if (_reader.SendsSize)
            {
                _owesSize = true;
                StartAnswering();
            }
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
        await _answering;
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

    /// <summary>
    /// Sends what the host is owed after what is on its way now, without waiting for that. A host that is
    /// busy with a long paste can need its output taken before it reads on.
    /// </summary>
    /// <returns>Completes at once, unless the host asks more and more and does not listen.</returns>
    private Task Answer(ReadOnlyMemory<byte> replies, bool owesSize)
    {
        lock (_owing)
        {
            _replies.Write(replies.Span);
            _owesSize |= owesSize;
            StartAnswering();
            return _replies.WrittenCount > MaxReplies ? _answering : Task.CompletedTask;
        }
    }

    /// <summary>One message takes all that is owed by the time it is sent. The caller has the lock.</summary>
    private void StartAnswering()
    {
        if (!_isAnswering && (_owesSize || _replies.WrittenCount > 0))
        {
            _isAnswering = true;
            _answering = Task.Run(AnswerAsync);
        }
    }

    private async Task AnswerAsync()
    {
        try
        {
            await SendAsync(() => Task.FromResult(TakeOwed()), CancellationToken.None);
        }
        catch (WrongStateException)
        {
            // The connection has ended, and the reading side finds out how.
        }
    }

    private ReadOnlyMemory<byte> TakeOwed()
    {
        lock (_owing)
        {
            // The size comes last, because the host has to know first that it gets one.
            if (_owesSize)
            {
                _replies.Write(TelnetWriter.Size(_size).Span);
            }

            var owed = _replies.WrittenSpan.ToArray();
            _replies.ResetWrittenCount();
            _owesSize = false;
            _isAnswering = false;
            return owed;
        }
    }

    /// <summary>
    /// Reads from the host only while there is room for its output and for the answers to it. So a host that
    /// sends too much, or asks without listening, holds up only itself.
    /// </summary>
    private async Task ReceiveAsync()
    {
        var received = new byte[64 * 1024];
        var text = new ArrayBufferWriter<byte>(received.Length);
        var reason = EndReason.ConnectionLost;
        try
        {
            while (await _socket.ReceiveAsync(received, _closing.Token) is > 0 and var length)
            {
                text.ResetWrittenCount();
                var replies = _reader.Read(received.AsSpan(0, length), text);
                await Answer(replies, _reader.TakeOwedSize());
                await _output.WriteAsync(text.WrittenMemory, _closing.Token);
            }

            reason = EndReason.ClosedByHost;
        }
        catch (Exception error) when (IsEnd(error))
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
