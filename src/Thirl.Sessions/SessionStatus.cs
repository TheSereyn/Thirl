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

    /// <summary>The saved password of the host is needed, and the user has to unlock it or to type the password.</summary>
    public sealed record AwaitingUnlock : SessionStatus;

    /// <summary>The user decides whether the saved password goes to this host, or types the password.</summary>
    public sealed record AwaitingSavedPassword(SavedPasswordQuestion Question) : SessionStatus;

    /// <summary>The key file needs its passphrase.</summary>
    /// <param name="Again">The last one did not open it.</param>
    public sealed record AwaitingPassphrase(bool Again) : SessionStatus;

    /// <param name="Again">The host refused the last password.</param>
    /// <param name="Saved">Why the saved password did not sign the session in, if there is one.</param>
    /// <param name="Refused">The saved password that the host refused, now or before, and that is still the same.</param>
    /// <param name="Key">Why the key did not do, if the session has one and the user does not know yet.</param>
    public sealed record AwaitingPassword(bool Again, SavedPasswordProblem? Saved = null, SavedPasswordVersion? Refused = null, KeyResult? Key = null) : SessionStatus;

    /// <summary>The host asks questions of its own.</summary>
    /// <param name="Asked">The questions.</param>
    /// <param name="CanSave">They only ask for the password, so the user can save the answer.</param>
    /// <param name="Saved">Why the saved password did not answer them, if they ask for it.</param>
    /// <param name="Refused">Likewise, when they only ask for the password.</param>
    /// <param name="Key">Why the key did not do, likewise.</param>
    public sealed record AwaitingAnswers(HostQuestions Asked, bool CanSave, SavedPasswordProblem? Saved = null, SavedPasswordVersion? Refused = null, KeyResult? Key = null) : SessionStatus;

    /// <param name="Protection">What protects it on its way to the host.</param>
    /// <param name="CanBreak">Whether it can send a break.</param>
    /// <param name="ControlLines">The lines of a serial port that the user can switch, or null.</param>
    /// <param name="CanSavePassword">The user typed a password that the host accepted, and wanted to save it.</param>
    public sealed record Connected(Protection Protection, bool CanBreak, ControlLines? ControlLines = null, bool CanSavePassword = false) : SessionStatus;

    /// <summary>The connection dropped, and Thirl connects again by itself.</summary>
    /// <param name="Reason">Why it dropped.</param>
    /// <param name="Attempt">The number of the next attempt, from 1.</param>
    /// <param name="Delay">The time until then.</param>
    public sealed record WaitingToReconnect(EndReason Reason, int Attempt, TimeSpan Delay) : SessionStatus;

    /// <param name="Reason">Why.</param>
    /// <param name="SignInMethods">What the host wants, for <see cref="EndReason.NoSupportedSignIn"/>. Otherwise empty.</param>
    /// <param name="PortGroup">Who may use the port, for <see cref="EndReason.NoPermission"/>, when that is known.</param>
    /// <param name="OlderAlgorithms">For <see cref="EndReason.NoSharedAlgorithm"/>, the older algorithms that a session would rely on if the user allowed them for the host. Empty when that would not help, and null when it is not known.</param>
    /// <param name="Key">What came of the user's key, if the host got that far and it did not sign the user in.</param>
    public sealed record Ended(EndReason Reason, IReadOnlyList<string> SignInMethods, PortGroup? PortGroup = null, IReadOnlyList<string>? OlderAlgorithms = null, KeyResult? Key = null) : SessionStatus;
}

/// <summary>Why a session ended. The interface turns each reason into words.</summary>
public enum EndReason
{
    /// <summary>The connection could not be made, for a reason without a code of its own.</summary>
    Failed,

    /// <summary>No address belongs to the name of the host.</summary>
    NameNotFound,

    /// <summary>The host answered that nothing listens on the port.</summary>
    Refused,

    /// <summary>The host could not be reached, or did not answer in time.</summary>
    NoAnswer,

    /// <summary>The host offers only algorithms that Thirl does not allow.</summary>
    NoSharedAlgorithm,

    /// <summary>The host did not accept the user, the password or the answers, and allows no more attempts.</summary>
    SignInFailed,

    /// <summary>The host allows no way to sign in that Thirl supports.</summary>
    NoSupportedSignIn,

    /// <summary>The host offered another key than the one that was accepted or trusted.</summary>
    HostKeyChanged,

    /// <summary>The trusted hosts could not be read or saved, so the host was not contacted, or not again.</summary>
    TrustedHostsUnavailable,

    /// <summary>The shell came to its end, for example because the user left it.</summary>
    ShellEnded,

    /// <summary>The host closed the connection.</summary>
    ClosedByHost,

    ClosedByUser,

    /// <summary>The connection broke after it was made, or the host has silently gone.</summary>
    ConnectionLost,

    /// <summary>The connection dropped, and no attempt to connect again succeeded in time.</summary>
    GaveUp,

    /// <summary>There is no serial port with this name.</summary>
    PortNotFound,

    /// <summary>Something else has the serial port open. Windows cannot tell that from a lack of permission.</summary>
    PortInUse,

    /// <summary>The user may not use the serial port.</summary>
    NoPermission,

    /// <summary>The serial port cannot do what the settings ask for.</summary>
    SettingsRefused,

    /// <summary>The serial port has gone, for example because its adapter was unplugged.</summary>
    DeviceRemoved,
}
