namespace Thirl.Sessions;

/// <summary>
/// Holds what a host printed until the interface asks for it. It holds a limited amount: a transport
/// that writes to a full buffer waits, and so reads no more from the host.
/// </summary>
public sealed class OutputBuffer
{
    /// <summary>Enough to keep the interface busy, and little enough that Ctrl+C soon shows.</summary>
    private const int Limit = 1024 * 1024;
    private const int MaxBatch = 256 * 1024;

    /// <summary>An object and not a <see cref="Lock"/>, because a writer waits on it for room.</summary>
    private readonly object _lock = new();
    private readonly Queue<byte[]> _chunks = [];
    private TaskCompletionSource _changed = NewSignal();
    private int _held;
    private bool _completed;

    /// <summary>Waits while the buffer is full, without holding up a thread. Output after the end is dropped.</summary>
    public async Task WriteAsync(ReadOnlyMemory<byte> output, CancellationToken cancellationToken)
    {
        while (true)
        {
            Task changed;
            lock (_lock)
            {
                if (_completed || output.IsEmpty)
                {
                    return;
                }

                if (_held < Limit)
                {
                    Add(output.Span);
                    return;
                }

                changed = _changed.Task;
            }

            await changed.WaitAsync(cancellationToken);
        }
    }

    /// <summary>Blocks the calling thread while the buffer is full. Output after the end is dropped.</summary>
    public void Write(ReadOnlySpan<byte> output)
    {
        lock (_lock)
        {
            while (_held >= Limit && !_completed)
            {
                Monitor.Wait(_lock);
            }

            if (_completed || output.IsEmpty)
            {
                return;
            }

            Add(output);
        }
    }

    /// <summary>No more output will come. What is held can still be read, and a waiting writer goes on.</summary>
    public void Complete()
    {
        lock (_lock)
        {
            _completed = true;
            Monitor.PulseAll(_lock);
            Signal();
        }
    }

    /// <summary>Waits for output, and returns all there is up to a limit. Empty when there is no more.</summary>
    public async ValueTask<ReadOnlyMemory<byte>> ReadAsync(CancellationToken cancellationToken)
    {
        while (true)
        {
            Task changed;
            lock (_lock)
            {
                if (_chunks.Count > 0)
                {
                    return TakeBatch();
                }

                if (_completed)
                {
                    return ReadOnlyMemory<byte>.Empty;
                }

                changed = _changed.Task;
            }

            await changed.WaitAsync(cancellationToken);
        }
    }

    private void Add(ReadOnlySpan<byte> output)
    {
        _chunks.Enqueue(output.ToArray());
        _held += output.Length;
        Signal();
    }

    private byte[] TakeBatch()
    {
        List<byte[]> taken = [_chunks.Dequeue()];
        var size = taken[0].Length;
        while (_chunks.TryPeek(out var next) && size + next.Length <= MaxBatch)
        {
            taken.Add(_chunks.Dequeue());
            size += next.Length;
        }

        _held -= size;
        Monitor.PulseAll(_lock);
        Signal();
        if (taken.Count == 1)
        {
            return taken[0];
        }

        var batch = new byte[size];
        var end = 0;
        foreach (var chunk in taken)
        {
            chunk.CopyTo(batch, end);
            end += chunk.Length;
        }

        return batch;
    }

    private void Signal()
    {
        _changed.TrySetResult();
        _changed = NewSignal();
    }

    private static TaskCompletionSource NewSignal()
    {
        return new(TaskCreationOptions.RunContinuationsAsynchronously);
    }
}
