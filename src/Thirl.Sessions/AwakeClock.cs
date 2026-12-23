namespace Thirl.Sessions;

/// <summary>
/// Measures time while the computer is awake. Systems differ in whether their timers go on during sleep, so
/// this looks for itself: a second that took much longer than a second was spent asleep.
/// </summary>
internal sealed class AwakeClock : IAsyncDisposable
{
    private static readonly TimeSpan _step = TimeSpan.FromSeconds(1);

    /// <summary>A busy computer can be this late. One that is later only makes sessions try early.</summary>
    private static readonly TimeSpan _late = TimeSpan.FromSeconds(10);

    private readonly TimeProvider _time;
    private readonly ITimer _timer;
    private readonly Lock _lock = new();
    private readonly List<Waiter> _waiters = [];
    private TimeSpan _awake;
    private long _timestamp;
    private DateTimeOffset _date;

    public AwakeClock(TimeProvider time)
    {
        _time = time;
        _timestamp = time.GetTimestamp();
        _date = time.GetUtcNow();
        _timer = time.CreateTimer(_ => Tick(), null, _step, _step);
    }

    /// <summary>The time awake since this clock started.</summary>
    public TimeSpan Now
    {
        get
        {
            lock (_lock)
            {
                Advance();
                return _awake;
            }
        }
    }

    /// <summary>Waits for a time awake, or until the computer wakes from sleep.</summary>
    public async Task DelayAsync(TimeSpan delay, CancellationToken cancellationToken)
    {
        Waiter waiter;
        lock (_lock)
        {
            Advance();
            waiter = new Waiter(_awake + delay);
            _waiters.Add(waiter);
        }

        try
        {
            await waiter.Done.Task.WaitAsync(cancellationToken);
        }
        finally
        {
            lock (_lock)
            {
                _waiters.Remove(waiter);
            }
        }
    }

    public ValueTask DisposeAsync()
    {
        return _timer.DisposeAsync();
    }

    private void Tick()
    {
        lock (_lock)
        {
            Advance();
        }
    }

    /// <summary>Counts the time since the last look, and ends the waits that are over.</summary>
    private void Advance()
    {
        var timestamp = _time.GetTimestamp();
        var date = _time.GetUtcNow();
        var elapsed = _time.GetElapsedTime(_timestamp, timestamp);
        // Some timers stand still during sleep. The date does not.
        var hasSlept = elapsed > _step + _late || date - _date > _step + _late;
        _timestamp = timestamp;
        _date = date;
        _awake += hasSlept ? _step : elapsed;
        foreach (var waiter in _waiters.Where(waiter => hasSlept || waiter.Until <= _awake))
        {
            waiter.Done.TrySetResult();
        }
    }

    private sealed record Waiter(TimeSpan Until)
    {
        public TaskCompletionSource Done { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }
}
