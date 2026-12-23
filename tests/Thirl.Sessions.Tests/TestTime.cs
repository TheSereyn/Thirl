namespace Thirl.Sessions.Tests;

/// <summary>A clock that a test moves by hand.</summary>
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
        var timer = new TestTimer(this, () => callback(state));
        timer.Change(dueTime, period);
        lock (_lock)
        {
            _timers.Add(timer);
        }

        return timer;
    }

    /// <summary>Lets whole seconds pass while the computer is awake, at least this long. Sessions look at the clock each second.</summary>
    public void Pass(TimeSpan time)
    {
        PassExactly(TimeSpan.FromSeconds(Math.Ceiling(time.TotalSeconds)));
    }

    /// <summary>Lets this time pass while the computer is awake. Each timer goes off when it is due.</summary>
    public void PassExactly(TimeSpan time)
    {
        TimeSpan end;
        lock (_lock)
        {
            end = _awake + time;
        }

        while (NextDue(end) is { } timer)
        {
            timer.GoOff();
        }

        lock (_lock)
        {
            _awake = end;
        }
    }

    /// <summary>Waits until something waits for exactly this long from now.</summary>
    public async Task UntilWaitingAsync(TimeSpan time, CancellationToken cancellationToken)
    {
        while (!IsWaiting(time))
        {
            await Task.Delay(1, cancellationToken);
        }
    }

    public bool IsWaiting(TimeSpan time)
    {
        lock (_lock)
        {
            return _timers.Exists(timer => timer.Due == _awake + time);
        }
    }

    /// <summary>Goes to when the next timer is due, but not beyond the end. Null when none is.</summary>
    private TestTimer? NextDue(TimeSpan end)
    {
        lock (_lock)
        {
            var timer = _timers.Where(timer => timer.Due <= end).MinBy(timer => timer.Due);
            _awake = timer?.Due ?? _awake;
            return timer;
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

    private sealed class TestTimer(TestTime time, Action goOff) : ITimer
    {
        private TimeSpan _period;

        /// <summary>When it goes off, in time awake. Null when it does not.</summary>
        public TimeSpan? Due { get; private set; }

        public void GoOff()
        {
            lock (time._lock)
            {
                Due = _period > TimeSpan.Zero ? Due + _period : null;
            }

            goOff();
        }

        public bool Change(TimeSpan dueTime, TimeSpan period)
        {
            lock (time._lock)
            {
                Due = dueTime < TimeSpan.Zero ? null : time._awake + dueTime;
                _period = period;
            }

            return true;
        }

        public void Dispose()
        {
            Change(Timeout.InfiniteTimeSpan, Timeout.InfiniteTimeSpan);
        }

        public ValueTask DisposeAsync()
        {
            Dispose();
            return ValueTask.CompletedTask;
        }
    }
}
