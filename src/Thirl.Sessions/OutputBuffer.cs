namespace Thirl.Sessions;

/// <summary>Holds what a host printed until the interface asks for it.</summary>
public sealed class OutputBuffer
{
    private const int MaxBatch = 256 * 1024;

    private readonly Lock _lock = new();
    private readonly Queue<byte[]> _chunks = [];
    private TaskCompletionSource _changed = NewSignal();
    private bool _completed;

    public void Write(ReadOnlySpan<byte> output)
    {
        lock (_lock)
        {
            if (_completed || output.IsEmpty)
            {
                return;
            }

            _chunks.Enqueue(output.ToArray());
            Signal();
        }
    }

    /// <summary>No more output will come. What is held can still be read.</summary>
    public void Complete()
    {
        lock (_lock)
        {
            _completed = true;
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

    private byte[] TakeBatch()
    {
        List<byte[]> taken = [_chunks.Dequeue()];
        var size = taken[0].Length;
        while (_chunks.TryPeek(out var next) && size + next.Length <= MaxBatch)
        {
            taken.Add(_chunks.Dequeue());
            size += next.Length;
        }

        return taken.Count == 1 ? taken[0] : [.. taken.SelectMany(chunk => chunk)];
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
