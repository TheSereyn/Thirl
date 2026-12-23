namespace Thirl.Sessions;

/// <summary>When a session that dropped tries again, and when it stops. It counts only time awake.</summary>
internal sealed class RetryPlan
{
    private static readonly TimeSpan _longestWait = TimeSpan.FromSeconds(30);
    private static readonly TimeSpan _limit = TimeSpan.FromMinutes(10);
    private static readonly TimeSpan _stable = TimeSpan.FromMinutes(1);

    /// <summary>The last attempt starts at the limit, and a clock that goes by the second can be late.</summary>
    private static readonly TimeSpan _margin = TimeSpan.FromSeconds(2);

    private TimeSpan _dropped;
    private int _attempt;

    /// <summary>The number of the next attempt, from 1.</summary>
    public int Attempt => _attempt + 1;

    /// <summary>The connection dropped. A session that was connected for long enough starts to count again.</summary>
    public void Drop(TimeSpan connected, TimeSpan now)
    {
        if (_attempt == 0 || now - connected >= _stable)
        {
            _dropped = now;
            _attempt = 0;
        }
    }

    /// <summary>The time until the next attempt. Null when it is time to give up.</summary>
    /// <param name="now">The time awake.</param>
    /// <param name="chance">From 0 to 1. Makes the wait a little longer, so that many sessions do not all try together.</param>
    public TimeSpan? Next(TimeSpan now, double chance)
    {
        var left = _dropped + _limit - now;
        if (left <= TimeSpan.Zero)
        {
            return null;
        }

        var wait = _attempt < 5 ? TimeSpan.FromSeconds(1 << _attempt) : _longestWait;
        wait *= 1 + (0.1 * chance);
        return wait < left ? wait : left;
    }

    /// <summary>Whether the time ran out while an attempt waited for its turn.</summary>
    public bool IsOver(TimeSpan now)
    {
        return now > _dropped + _limit + _margin;
    }

    /// <summary>An attempt starts.</summary>
    public void Try()
    {
        _attempt++;
    }
}
