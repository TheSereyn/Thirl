using System.Collections.Concurrent;
using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>The ways to reach a host or a device.</summary>
public sealed record Transports(ISshTransport Ssh, ITelnetTransport Telnet, ISerialTransport Serial);

/// <summary>Every session of the user, by its id.</summary>
/// <param name="transports">Reach the hosts.</param>
/// <param name="trustedHosts">The hosts that the user trusts.</param>
/// <param name="onChange">Gets every change of every session, in the order of that session.</param>
/// <param name="onPaste">Gets how far a paste into a serial port is, if it takes a while, and null at its end.</param>
/// <param name="time">The clock for the waits before a session connects again, and in a paste.</param>
/// <param name="passwords">Whether and how sessions keep their password for that.</param>
/// <param name="savedPasswords">The passwords that the user saved.</param>
public sealed class SessionList(Transports transports, TrustedHosts trustedHosts, Action<Session, SessionStatus> onChange, Action<Session, PasteProgress?> onPaste, TimeProvider time, PasswordKeeping passwords, ISavedPasswords savedPasswords) : IAsyncDisposable
{
    private readonly Retries _retries = new(time);

    private readonly SavedPasswordTries _tries = new(time);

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

    /// <summary>Starts to connect over SSH, and returns at once. Changes tell how it goes.</summary>
    /// <param name="address">The host and the user.</param>
    /// <param name="size">The size of the terminal.</param>
    /// <param name="savedPasswordId">The saved password to sign in with, or null to ask the user.</param>
    /// <param name="allowsOlderAlgorithms">The user allowed algorithms for this host that are less safe, for when it has no better ones.</param>
    public Session Open(HostAddress address, TerminalSize size, string? savedPasswordId = null, bool allowsOlderAlgorithms = false)
    {
        ArgumentNullException.ThrowIfNull(address);
        var saved = new SessionSavedPassword(savedPasswords, _tries, savedPasswordId, address.Place);
        return Open(session => new SshLink(session, transports.Ssh, trustedHosts, passwords, saved, address, allowsOlderAlgorithms), size);
    }

    /// <summary>Starts to connect over Telnet, likewise.</summary>
    public Session Open(TelnetAddress address, TerminalSize size)
    {
        return Open(session => new TelnetLink(session, transports.Telnet, address), size);
    }

    /// <summary>Starts to open a serial port, likewise.</summary>
    public Session Open(SerialAddress address, TerminalSize size)
    {
        return Open(session => new SerialLink(session, transports.Serial, address, time, progress => onPaste(session, progress)), size);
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

    private Session Open(Func<Session, ILink> link, TerminalSize size)
    {
        var session = new Session(link, _retries, size, onChange);
        _sessions[session.Id] = session;
        return session;
    }

    public async ValueTask DisposeAsync()
    {
        await Task.WhenAll(_sessions.Keys.Select(CloseAsync));
        await _retries.DisposeAsync();
    }
}
