using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>What all sessions share when they connect again: a clock, and a limit to how many try at once.</summary>
internal sealed class Retries(TimeProvider time) : IAsyncDisposable
{
    /// <summary>So that many sessions that dropped together do not flood the network or a host.</summary>
    private const int MostAttempts = 10;

    private readonly AwakeClock _clock = new(time);

    [SuppressMessage("Usage", "CA2213", Justification = "It holds nothing to release, and a session that is still closing can use it.")]
    private readonly SemaphoreSlim _attempts = new(MostAttempts);

    /// <summary>The time awake.</summary>
    public TimeSpan Now => _clock.Now;

    /// <summary>Waits for a time, and then for a turn. Whoever gets one has to call <see cref="EndTurn"/>.</summary>
    public async Task WaitForTurnAsync(TimeSpan delay, CancellationToken cancellationToken)
    {
        await _clock.DelayAsync(delay, cancellationToken);
        await _attempts.WaitAsync(cancellationToken);
    }

    public void EndTurn()
    {
        _attempts.Release();
    }

    public ValueTask DisposeAsync()
    {
        return _clock.DisposeAsync();
    }
}
