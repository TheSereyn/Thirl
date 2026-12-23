using System.Collections.Concurrent;
using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>Every session of the user, by its id.</summary>
public sealed class SessionList(ITransport transport, TrustedHosts trustedHosts, Action<Session, SessionStatus> onChange) : IAsyncDisposable
{
    private readonly ConcurrentDictionary<string, Session> _sessions = new();

    /// <summary>Starts to connect, and returns at once. Changes tell how it goes.</summary>
    public Session Open(HostAddress address, TerminalSize size)
    {
        var session = new Session(transport, trustedHosts, address, size, onChange);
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
    }
}
