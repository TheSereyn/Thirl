using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>Where a session is in its life.</summary>
[SuppressMessage("Design", "CA1034", Justification = "The nested types are the only cases, and read as SessionStatus.Connected.")]
public abstract record SessionStatus
{
    private SessionStatus()
    {
    }

    public sealed record Connecting : SessionStatus;

    /// <summary>The user decides whether this is the right host.</summary>
    public sealed record AwaitingHostKey(HostKey Key) : SessionStatus;

    /// <summary>A trusted host offered another key. The user keeps it blocked, or replaces the key.</summary>
    public sealed record HostKeyChanged(HostKey Key, IReadOnlyList<HostKey> Trusted) : SessionStatus;

    public sealed record AwaitingPassword : SessionStatus;

    public sealed record Connected(string KeyExchange) : SessionStatus;

    public sealed record Ended(EndReason Reason) : SessionStatus;
}

/// <summary>Why a session ended. The interface turns each reason into words.</summary>
public enum EndReason
{
    /// <summary>The connection could not be made.</summary>
    Failed,

    /// <summary>The host offered another key than the one that was accepted or trusted.</summary>
    HostKeyChanged,

    /// <summary>The trusted hosts could not be read or saved, so the host was not contacted, or not again.</summary>
    TrustedHostsUnavailable,

    ClosedByHost,

    ClosedByUser,

    /// <summary>The connection broke after it was made.</summary>
    ConnectionLost,
}
