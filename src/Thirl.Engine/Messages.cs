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
            SessionStatus.AwaitingPassword(var again) => new(sessionId, SessionPhase.AwaitingPassword, Again: again),
            SessionStatus.AwaitingAnswers(var asked) => new(
                sessionId,
                SessionPhase.AwaitingAnswers,
                Again: asked.Again,
                Instruction: asked.Instruction,
                Questions: [.. asked.Questions.Select(question => new HostQuestionInfo(question.Text, question.IsVisible))]),
            SessionStatus.Connected(var protection, var canBreak) => new(sessionId, SessionPhase.Connected, Protection: ToInfo(protection), CanBreak: canBreak),
            SessionStatus.WaitingToReconnect(var reason, var attempt, var delay) => new(
                sessionId,
                SessionPhase.WaitingToReconnect,
                Reason: ToCode(reason),
                Attempt: attempt,
                DelayMilliseconds: (int)delay.TotalMilliseconds),
            SessionStatus.Ended(var reason, var methods) => new(sessionId, SessionPhase.Ended, Reason: ToCode(reason), SignInMethods: methods),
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
            AddressProblem.UnexpectedUsername => ErrorCodes.UnexpectedUsername,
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

    private static string ToCode(EndReason reason)
    {
        return JsonNamingPolicy.CamelCase.ConvertName(reason.ToString());
    }

    private static ProtectionInfo ToInfo(Protection protection)
    {
        return protection switch
        {
            Protection.Encrypted(var method) => new(ProtectionKind.Encrypted, new KeyExchangeInfo(method.Name, method.IsPostQuantum)),
            Protection.NotEncrypted => new(ProtectionKind.NotEncrypted),
            _ => throw new ArgumentOutOfRangeException(nameof(protection), protection, "Unknown protection."),
        };
    }

    private static HostKeyInfo ToInfo(HostKey key)
    {
        return new HostKeyInfo(key.Type, key.Fingerprint);
    }
}
