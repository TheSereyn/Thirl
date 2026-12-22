using Renci.SshNet;
using Renci.SshNet.Common;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>A shell on a host, over one SSH connection.</summary>
internal sealed class SshShell : IShell
{
    public const int StreamBufferSize = 64 * 1024;

    private readonly SshClient _client;
    private readonly ShellStream _stream;
    private readonly OutputBuffer _output = new();
    private readonly SemaphoreSlim _writing = new(1);
    private readonly Lock _draining = new();
    private readonly byte[] _chunk = new byte[StreamBufferSize];
    private readonly TaskCompletionSource<EndReason> _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private bool _disposed;

    /// <param name="client">The connection, which the shell disposes.</param>
    /// <param name="stream">The shell's input and output, which the shell disposes.</param>
    /// <param name="lost">Cancelled when the connection is lost.</param>
    public SshShell(SshClient client, ShellStream stream, CancellationToken lost)
    {
        _client = client;
        _stream = stream;
        KeyExchange = client.ConnectionInfo.CurrentKeyExchangeAlgorithm ?? "";

        _stream.DataReceived += (_, _) => Drain();
        _stream.Closed += (_, _) => End(EndReason.ClosedByHost);
        lost.Register(() => End(EndReason.ConnectionLost));

        // For what happened before we listened.
        _ = Task.Run(Drain, CancellationToken.None);
        if (!_stream.CanWrite)
        {
            End(EndReason.ClosedByHost);
        }
    }

    public string KeyExchange { get; }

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

        // SSH.NET says goodbye with blocking calls.
        await Task.Run(() =>
        {
            _stream.Dispose();
            _client.Dispose();
        });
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
                _output.Write(_chunk.AsSpan(0, count));
            }
        }
    }

    private void End(EndReason reason)
    {
        Drain();
        _output.Complete();
        _ended.TrySetResult(reason);
    }
}
