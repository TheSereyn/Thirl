namespace Thirl.Sessions.Tests;

/// <summary>A clock that a test moves by hand, second by second.</summary>
internal sealed class TestTime : TimeProvider
{
    private readonly Lock _lock = new();
    private readonly List<TestTimer> _timers = [];
    private TimeSpan _awake;
    private TimeSpan _asleep;
    private TimeSpan _counted;

    public override long TimestampFrequency => TimeSpan.TicksPerSecond;

    public override long GetTimestamp()
    {
        lock (_lock)
        {
            return (_awake + _counted).Ticks;
        }
    }

    public override DateTimeOffset GetUtcNow()
    {
        lock (_lock)
        {
            return new DateTimeOffset(2026, 1, 1, 0, 0, 0, TimeSpan.Zero) + _awake + _asleep;
        }
    }

    public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
    {
        var timer = new TestTimer(() => callback(state));
        lock (_lock)
        {
            _timers.Add(timer);
        }

        return timer;
    }

    /// <summary>Lets time pass while the computer is awake. The timers go off each second.</summary>
    public void Pass(TimeSpan time)
    {
        for (var second = 0; second < time.TotalSeconds; second++)
        {
            List<TestTimer> timers;
            lock (_lock)
            {
                _awake += TimeSpan.FromSeconds(1);
                timers = [.. _timers];
            }

            timers.ForEach(timer => timer.GoOff());
        }
    }

    /// <summary>Lets the computer sleep. No timer goes off until it wakes.</summary>
    /// <param name="time">How long.</param>
    /// <param name="isCounted">Whether the timestamps of the system go on meanwhile. The date always does.</param>
    public void Sleep(TimeSpan time, bool isCounted)
    {
        lock (_lock)
        {
            _asleep += time;
            _counted += isCounted ? time : TimeSpan.Zero;
        }

        Pass(TimeSpan.FromSeconds(1));
    }

    private sealed class TestTimer(Action goOff) : ITimer
    {
        private volatile bool _disposed;

        public void GoOff()
        {
            if (!_disposed)
            {
                goOff();
            }
        }

        public bool Change(TimeSpan dueTime, TimeSpan period)
        {
            return true;
        }

        public void Dispose()
        {
            _disposed = true;
        }

        public ValueTask DisposeAsync()
        {
            Dispose();
            return ValueTask.CompletedTask;
        }
    }
}
