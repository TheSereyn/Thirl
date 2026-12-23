using System.Collections.Concurrent;
using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>Every session of the user, by its id.</summary>
/// <param name="transport">Reaches the hosts.</param>
/// <param name="trustedHosts">The hosts that the user trusts.</param>
/// <param name="onChange">Gets every change of every session, in the order of that session.</param>
/// <param name="time">The clock for the waits before a session connects again.</param>
public sealed class SessionList(ITransport transport, TrustedHosts trustedHosts, Action<Session, SessionStatus> onChange, TimeProvider time) : IAsyncDisposable
{
    /// <summary>So that many sessions that dropped together do not flood the network or a host.</summary>
    private const int MostAttempts = 10;

    private readonly AwakeClock _clock = new(time);

    [SuppressMessage("Usage", "CA2213", Justification = "It holds nothing to release, and a session that is still closing can use it.")]
    private readonly SemaphoreSlim _attempts = new(MostAttempts);

    private readonly ConcurrentDictionary<string, Session> _sessions = new();

    /// <summary>Starts to connect, and returns at once. Changes tell how it goes.</summary>
    public Session Open(HostAddress address, TerminalSize size)
    {
        var session = new Session(transport, trustedHosts, address, size, onChange, _clock, _attempts);
        _sessions[session.Id] = session;
        return session;
    }

    public bool TryGet(string id, [NotNullWhen(true)] out Session? session)
    {
        return _sessions.TryGetValue(id, out session);
    }

    /// <summary>Ends a session and forgets it, with the output that was not read.</summary>
    public async Task<bool> CloseAsync(string id)
    {
        if (!_sessions.TryRemove(id, out var session))
        {
            return false;
        }

        await session.DisposeAsync();
        return true;
    }

    public async ValueTask DisposeAsync()
    {
        await Task.WhenAll(_sessions.Keys.Select(CloseAsync));
        await _clock.DisposeAsync();
    }
}
