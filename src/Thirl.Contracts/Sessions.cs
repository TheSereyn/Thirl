namespace Thirl.Contracts;

/// <summary>Starts to connect to an address such as <c>deploy@web-01:2222</c>.</summary>
public sealed record OpenSessionRequest(string Address, int Columns, int Rows);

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

/// <summary>What the user typed. The bytes travel as base64.</summary>
public sealed record WriteRequest(string SessionId, ReadOnlyMemory<byte> Data);

public sealed record ResizeRequest(string SessionId, int Columns, int Rows);

public sealed record ReadOutputRequest(string SessionId);

/// <summary>The next output, as the bytes the host sent. A character can be split between two batches.</summary>
public sealed record OutputBatch(ReadOnlyMemory<byte> Data, bool Completed);

public sealed record CloseSessionRequest(string SessionId);

/// <summary>Tells the interface about every step in the life of a session.</summary>
/// <param name="SessionId">The session.</param>
/// <param name="State">Where it is now.</param>
/// <param name="HostKey">The key to decide on, in <see cref="SessionPhase.AwaitingHostKey"/> and <see cref="SessionPhase.HostKeyChanged"/>.</param>
/// <param name="TrustedKeys">The keys that are trusted for the host, in <see cref="SessionPhase.HostKeyChanged"/>.</param>
/// <param name="KeyExchange">The method that protects the session, in <see cref="SessionPhase.Connected"/>.</param>
/// <param name="Reason">Why it ended, in <see cref="SessionPhase.Ended"/>. A code, such as <c>closedByHost</c>.</param>
public sealed record SessionChanged(
    string SessionId,
    SessionPhase State,
    HostKeyInfo? HostKey = null,
    IReadOnlyList<HostKeyInfo>? TrustedKeys = null,
    string? KeyExchange = null,
    string? Reason = null);

public sealed record HostKeyInfo(string Type, string Fingerprint);

public enum SessionPhase
{
    Connecting,
    AwaitingHostKey,
    HostKeyChanged,
    AwaitingPassword,
    Connected,
    Ended,
}
