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
            SessionStatus.AwaitingHostKey(var key) => new(sessionId, SessionPhase.AwaitingHostKey, HostKey: ToInfo(key)),
            SessionStatus.HostKeyChanged(var key, var trusted) => new(sessionId, SessionPhase.HostKeyChanged, HostKey: ToInfo(key), TrustedKeys: [.. trusted.Select(ToInfo)]),
            SessionStatus.AwaitingPassword => new(sessionId, SessionPhase.AwaitingPassword),
            SessionStatus.Connected(var keyExchange) => new(sessionId, SessionPhase.Connected, KeyExchange: keyExchange),
            SessionStatus.Ended(var reason) => new(sessionId, SessionPhase.Ended, Reason: JsonNamingPolicy.CamelCase.ConvertName(reason.ToString())),
            _ => throw new ArgumentOutOfRangeException(nameof(status), status, "Unknown status."),
        };
    }

    public static int ToCode(AddressProblem problem)
    {
        return problem switch
        {
            AddressProblem.InvalidHost => ErrorCodes.InvalidHost,
            AddressProblem.InvalidPort => ErrorCodes.InvalidPort,
            AddressProblem.InvalidUsername => ErrorCodes.InvalidUsername,
            AddressProblem.MissingUsername => ErrorCodes.MissingUsername,
            _ => throw new ArgumentOutOfRangeException(nameof(problem), problem, "Unknown problem."),
        };
    }

    public static HostKeyDecision ToDecision(HostKeyAnswer answer)
    {
        return answer switch
        {
            HostKeyAnswer.Cancel => HostKeyDecision.Cancel,
            HostKeyAnswer.Once => HostKeyDecision.Once,
            HostKeyAnswer.Trust => HostKeyDecision.Trust,
            HostKeyAnswer.Replace => HostKeyDecision.Replace,
            _ => throw new ArgumentOutOfRangeException(nameof(answer), answer, "Unknown answer."),
        };
    }

    private static HostKeyInfo ToInfo(HostKey key)
    {
        return new HostKeyInfo(key.Type, key.Fingerprint);
    }
}
