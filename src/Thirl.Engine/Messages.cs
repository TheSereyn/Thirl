using System.Text.Json;
using Thirl.Contracts;
using Thirl.Sessions;

namespace Thirl.Engine;

/// <summary>Turns what happens in the sessions into messages.</summary>
internal static class Messages
{
    public static SessionChanged ToChange(string sessionId, SessionStatus status)
    {
        return status switch
        {
            SessionStatus.Connecting => new(sessionId, SessionPhase.Connecting),
            SessionStatus.AwaitingHostKey(var key) => new(sessionId, SessionPhase.AwaitingHostKey, HostKey: new(key.Type, key.Fingerprint)),
            SessionStatus.AwaitingPassword => new(sessionId, SessionPhase.AwaitingPassword),
            SessionStatus.Connected(var keyExchange) => new(sessionId, SessionPhase.Connected, KeyExchange: keyExchange),
            SessionStatus.Ended(var reason) => new(sessionId, SessionPhase.Ended, Reason: JsonNamingPolicy.CamelCase.ConvertName(reason.ToString())),
            _ => throw new ArgumentOutOfRangeException(nameof(status), status, "Unknown status."),
        };
    }
}
