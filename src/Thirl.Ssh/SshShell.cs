using Renci.SshNet;
using Renci.SshNet.Common;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>A shell on a host, over one SSH connection.</summary>
internal sealed class SshShell : IShell
{
    public const int StreamBufferSize = 64 * 1024;

    /// <summary>The time to say goodbye. A host that has gone does not answer, and the user should not wait for it.</summary>
    private static readonly TimeSpan _goodbyeLimit = TimeSpan.FromSeconds(2);

    private readonly SshClient _client;
    private readonly ShellStream _stream;
    private readonly OutputBuffer _output = new();
    private readonly SemaphoreSlim _writing = new(1);
    private readonly Lock _draining = new();
    private readonly byte[] _chunk = new byte[StreamBufferSize];
    private readonly TaskCompletionSource<EndReason> _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private readonly HeartBeat _heartBeat;
    private readonly CancellationTokenSource _watching = new();
    private volatile bool _isHoldingUp;
    private bool _disposed;

    /// <param name="client">The connection, which the shell disposes.</param>
    /// <param name="stream">The shell's input and output, which the shell disposes.</param>
    /// <param name="end">Tells when the connection has ended.</param>
    /// <param name="heartBeat">Tells when the host has silently gone.</param>
    public SshShell(SshClient client, ShellStream stream, ConnectionEnd end, HeartBeat heartBeat)
    {
        _client = client;
        _stream = stream;
        _heartBeat = heartBeat;
        Protection = new Protection.Encrypted(Algorithms.KeyExchangeOf(client.ConnectionInfo), Algorithms.OlderOnesOf(client.ConnectionInfo));

        _stream.DataReceived += (_, _) => Drain();
        _stream.Closed += (_, _) => End(EndReason.ShellEnded);
        if (end.Reason is { } reason)
        {
            End(reason);
        }

        // SSH.NET tells late that the shell has ended, and the host can close the connection before that.
        end.Token.Register(() => End(_stream.CanWrite && end.Reason is { } reason ? reason : EndReason.ShellEnded));
        _ = WatchAsync(end, _watching.Token);

        // For what happened before we listened.
        _ = Task.Run(Drain, CancellationToken.None);
        if (!_stream.CanWrite)
        {
            End(EndReason.ShellEnded);
        }
    }

    public Protection Protection { get; }

    /// <summary>SSH has a message for it, but the shell of SSH.NET does not offer it.</summary>
    public bool CanBreak => false;

    public Task<EndReason> Ended => _ended.Task;

    public ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        return _output.ReadAsync(cancellationToken);
    }

    public async Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        try
        {
            // One at a time and in order. SSH.NET blocks while the host is not reading.
            await _writing.WaitAsync(cancellationToken);
            try
            {
                await Task.Run(() => Send(input.Span), cancellationToken);
            }
            finally
            {
                _writing.Release();
            }
        }
        catch (Exception error) when (error is ObjectDisposedException or SshException)
        {
            throw new WrongStateException("The shell has ended.", error);
        }
    }

    public void Resize(TerminalSize size)
    {
        try
        {
            _stream.ChangeWindowSize((uint)size.Columns, (uint)size.Rows, 0, 0);
        }
        catch (Exception error) when (error is ObjectDisposedException or SshException)
        {
            // The shell has just ended, and its size no longer matters.
        }
    }

    public Task SendBreakAsync(CancellationToken cancellationToken)
    {
        throw new NotSupportedException();
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;

        // Before anything else, because a full buffer holds up the thread that SSH.NET ends with.
        _output.Complete();
        End(EndReason.ClosedByUser);
        await _watching.CancelAsync();
        _watching.Dispose();

        // A host that stopped in the middle of new keys must not hold up the goodbye for ever.
        _client.ConnectionInfo.Timeout = _goodbyeLimit;

        // SSH.NET says goodbye with blocking calls. It goes on in the background when they take too long.
        var goodbye = Task.Run(() =>
        {
            _stream.Dispose();
            _client.Dispose();
        });
        try
        {
            await goodbye.WaitAsync(_goodbyeLimit);
        }
        catch (TimeoutException)
        {
            await Console.Error.WriteLineAsync("A host did not let go of its connection in time.");
        }

        _writing.Dispose();
    }

    private void Send(ReadOnlySpan<byte> input)
    {
        _stream.Write(input);
        _stream.Flush();
    }

    /// <summary>
    /// Moves output out of SSH.NET's own buffer, which has no limit, so that there is no second copy of
    /// it. While ours is full this holds up the thread that reads from the host. Then the network's
    /// buffers fill, and the host has to wait. SSH.NET's window does not do that: it grants the host more
    /// room as soon as data arrives.
    /// </summary>
    private void Drain()
    {
        lock (_draining)
        {
            while (_stream.DataAvailable)
            {
                var count = _stream.Read(_chunk);
                _isHoldingUp = true;
                _output.Write(_chunk.AsSpan(0, count));
                _heartBeat.Hear();
                _isHoldingUp = false;
            }
        }
    }

    private async Task WatchAsync(ConnectionEnd end, CancellationToken cancellationToken)
    {
        try
        {
            await _heartBeat.WaitForSilenceAsync(() => _isHoldingUp, cancellationToken);
            end.Report(EndReason.ConnectionLost);
        }
        catch (OperationCanceledException)
        {
            // The shell has ended in another way.
        }
    }

    private void End(EndReason reason)
    {
        Drain();
        _output.Complete();
        _ended.TrySetResult(reason);
    }
}
