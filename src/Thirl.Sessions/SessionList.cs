using System.Collections.Concurrent;
using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>Every session of the user, by its id.</summary>
/// <param name="transport">Reaches the hosts.</param>
/// <param name="trustedHosts">The hosts that the user trusts.</param>
/// <param name="onChange">Gets every change of every session, in the order of that session.</param>
/// <param name="time">The clock for the waits before a session connects again.</param>
/// <param name="passwords">Whether and how sessions keep their password for that.</param>
public sealed class SessionList(ITransport transport, TrustedHosts trustedHosts, Action<Session, SessionStatus> onChange, TimeProvider time, PasswordKeeping passwords) : IAsyncDisposable
{
    private readonly Retries _retries = new(time);

    private readonly ConcurrentDictionary<string, Session> _sessions = new();

    /// <summary>The user switches the keeping of passwords on or off. Off forgets every kept one at once.</summary>
    public void KeepPasswords(bool isOn)
    {
        passwords.IsOff = !isOn;
        if (!isOn)
        {
            foreach (var session in _sessions.Values)
            {
                session.ForgetPassword();
            }
        }
    }

    /// <summary>Starts to connect, and returns at once. Changes tell how it goes.</summary>
    public Session Open(HostAddress address, TerminalSize size)
    {
        var session = new Session(transport, trustedHosts, _retries, passwords, address, size, onChange);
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
        await _retries.DisposeAsync();
    }
}
