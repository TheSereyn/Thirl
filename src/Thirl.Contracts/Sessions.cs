namespace Thirl.Contracts;

/// <summary>Starts to connect to an address, such as <c>deploy@web-01:2222</c> for SSH or <c>console-01</c> for Telnet.</summary>
public sealed record OpenSessionRequest(SessionKind Kind, string Address, int Columns, int Rows);

public enum SessionKind
{
    Ssh,
    Telnet,
}

public sealed record OpenSessionResponse(string SessionId);

/// <summary>
/// The user's decision on a host's key. <see cref="SessionPhase.AwaitingHostKey"/> takes once or trust, and
/// <see cref="SessionPhase.HostKeyChanged"/> takes replace. Both take cancel.
/// </summary>
public sealed record AnswerHostKeyRequest(string SessionId, HostKeyAnswer Answer);

public enum HostKeyAnswer
{
    Cancel,
    Once,
    Trust,
    Replace,
}

public sealed record AnswerPasswordRequest(string SessionId, string Password)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return $"{nameof(AnswerPasswordRequest)} {{ {nameof(SessionId)} = {SessionId} }}";
    }
}

/// <summary>The answers to the questions in <see cref="SessionPhase.AwaitingAnswers"/>, in their order.</summary>
public sealed record AnswerQuestionsRequest(string SessionId, IReadOnlyList<string> Answers)
{
    /// <summary>Leaves the answers out, so that no log can hold them.</summary>
    public override string ToString()
    {
        return $"{nameof(AnswerQuestionsRequest)} {{ {nameof(SessionId)} = {SessionId} }}";
    }
}

/// <summary>What the user typed. The bytes travel as base64.</summary>
public sealed record WriteRequest(string SessionId, ReadOnlyMemory<byte> Data);

/// <summary>Interrupts a device that takes no other input. Only for a session that says it can.</summary>
public sealed record SendBreakRequest(string SessionId);

public sealed record ResizeRequest(string SessionId, int Columns, int Rows);

public sealed record ReadOutputRequest(string SessionId);

/// <summary>The next output, as the bytes the host sent. A character can be split between two batches.</summary>
public sealed record OutputBatch(ReadOnlyMemory<byte> Data, bool Completed);

public sealed record CloseSessionRequest(string SessionId);

/// <summary>Tries at once, instead of waiting for the next attempt.</summary>
public sealed record ReconnectNowRequest(string SessionId);

/// <summary>Ends a session that dropped, instead of connecting again.</summary>
public sealed record StopRetryingRequest(string SessionId);

/// <summary>Tells the interface about every step in the life of a session.</summary>
/// <param name="SessionId">The session.</param>
/// <param name="State">Where it is now.</param>
/// <param name="HostKey">The key to decide on, in <see cref="SessionPhase.AwaitingHostKey"/> and <see cref="SessionPhase.HostKeyChanged"/>.</param>
/// <param name="TrustedKeys">The keys that are trusted for the host, in <see cref="SessionPhase.HostKeyChanged"/>.</param>
/// <param name="Protection">What protects the session on its way to the host, in <see cref="SessionPhase.Connected"/>.</param>
/// <param name="CanBreak">Whether it can send a break, likewise.</param>
/// <param name="Reason">Why it ended, in <see cref="SessionPhase.Ended"/>, or dropped, in <see cref="SessionPhase.WaitingToReconnect"/>. A code, such as <c>closedByHost</c>.</param>
/// <param name="SignInMethods">What the host wants, when it ended because Thirl supports none of it. Names from SSH, such as <c>publickey</c>.</param>
/// <param name="Again">Whether the last answer was wrong, in <see cref="SessionPhase.AwaitingPassword"/> and <see cref="SessionPhase.AwaitingAnswers"/>.</param>
/// <param name="Instruction">What the host says about its questions, in <see cref="SessionPhase.AwaitingAnswers"/>. Plain text that can be empty.</param>
/// <param name="Questions">What the host asks, in <see cref="SessionPhase.AwaitingAnswers"/>.</param>
/// <param name="Attempt">The number of the next attempt, from 1, in <see cref="SessionPhase.WaitingToReconnect"/>.</param>
/// <param name="DelayMilliseconds">The time until then, in <see cref="SessionPhase.WaitingToReconnect"/>.</param>
public sealed record SessionChanged(
    string SessionId,
    SessionPhase State,
    HostKeyInfo? HostKey = null,
    IReadOnlyList<HostKeyInfo>? TrustedKeys = null,
    ProtectionInfo? Protection = null,
    bool? CanBreak = null,
    string? Reason = null,
    IReadOnlyList<string>? SignInMethods = null,
    bool? Again = null,
    string? Instruction = null,
    IReadOnlyList<HostQuestionInfo>? Questions = null,
    int? Attempt = null,
    int? DelayMilliseconds = null);

/// <param name="Text">The question, in the words of the host.</param>
/// <param name="IsVisible">Whether the answer may show while the user types it.</param>
public sealed record HostQuestionInfo(string Text, bool IsVisible);

public sealed record HostKeyInfo(string Type, string Fingerprint);

/// <param name="Kind">Whether anybody on the way can read the session.</param>
/// <param name="KeyExchange">The method that protects its keys, when it is encrypted.</param>
public sealed record ProtectionInfo(ProtectionKind Kind, KeyExchangeInfo? KeyExchange = null);

public enum ProtectionKind
{
    Encrypted,
    NotEncrypted,
}

/// <param name="Name">The method's name in SSH, such as <c>mlkem768x25519-sha256</c>.</param>
/// <param name="IsPostQuantum">Whether it also protects against a quantum computer.</param>
public sealed record KeyExchangeInfo(string Name, bool IsPostQuantum);

public enum SessionPhase
{
    Connecting,
    AwaitingHostKey,
    HostKeyChanged,
    AwaitingPassword,
    AwaitingAnswers,
    Connected,
    WaitingToReconnect,
    Ended,
}
