namespace Thirl.Contracts;

/// <summary>
/// Starts to connect to an address, such as <c>deploy@web-01:2222</c> for SSH, <c>console-01</c> for Telnet, or
/// <c>/dev/ttyUSB0</c> for a serial port.
/// </summary>
/// <param name="Line">How to use a serial port, and only for that.</param>
/// <param name="PasswordId">The saved password to sign in with over SSH, or null to ask the user.</param>
/// <param name="KeyFile">The path of the private key to sign in with over SSH, or null for another way.</param>
/// <param name="Agent">How to sign in with the SSH agent, or null for another way.</param>
/// <param name="AllowsOlderAlgorithms">The user allowed algorithms for this SSH host that are less safe, for when it has no better ones.</param>
public sealed record OpenSessionRequest(SessionKind Kind, string Address, int Columns, int Rows, LineSettingsInfo? Line = null, string? PasswordId = null, string? KeyFile = null, AgentChoiceInfo? Agent = null, bool AllowsOlderAlgorithms = false);

/// <param name="BaudRate">Any that the port can do.</param>
/// <param name="DataBits">From 5 to 8.</param>
/// <param name="StopBits">1 or 2.</param>
/// <param name="Dtr">Whether DTR is on from the start.</param>
/// <param name="Rts">Whether RTS is on from the start. Without a meaning when flow control uses it.</param>
/// <param name="PasteWaitMilliseconds">The wait after each pasted line, from 0 to 1000.</param>
public sealed record LineSettingsInfo(int BaudRate, int DataBits, LineParity Parity, int StopBits, LineFlowControl FlowControl, bool Dtr, bool Rts, int PasteWaitMilliseconds);

public enum LineParity
{
    None,
    Odd,
    Even,
}

public enum LineFlowControl
{
    None,
    RtsCts,
    XonXoff,
}

/// <summary>The names of the serial ports that this computer has now.</summary>
public sealed record ListPortsResponse(IReadOnlyList<string> Ports);

public enum SessionKind
{
    Ssh,
    Telnet,
    Serial,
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

/// <param name="Save">The user wants to save it. Once the host has accepted it, <see cref="SessionPhase.Connected"/> says that it can be saved.</param>
public sealed record AnswerPasswordRequest(string SessionId, string Password, bool Save = false)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return $"{nameof(AnswerPasswordRequest)} {{ {nameof(SessionId)} = {SessionId} }}";
    }
}

/// <summary>What opens the key file of the session, in <see cref="SessionPhase.AwaitingPassphrase"/>.</summary>
public sealed record AnswerPassphraseRequest(string SessionId, string Passphrase)
{
    /// <summary>Leaves the passphrase out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return $"{nameof(AnswerPassphraseRequest)} {{ {nameof(SessionId)} = {SessionId} }}";
    }
}

/// <summary>The user types the password of the host, in <see cref="SessionPhase.AwaitingUnlock"/> and <see cref="SessionPhase.AwaitingSavedPassword"/>.</summary>
public sealed record SkipSavedPasswordRequest(string SessionId);

/// <summary>The user wants the saved password sent to the host, in <see cref="SessionPhase.AwaitingSavedPassword"/>. The vault remembers it.</summary>
/// <param name="SessionId">Which session.</param>
/// <param name="IsHostConfirmed">The user agreed to the host in a window of the system, which the page cannot do. Needed when <see cref="PasswordQuestionInfo.IsOtherHost"/> is set.</param>
public sealed record UseSavedPasswordRequest(string SessionId, bool IsHostConfirmed);

/// <summary>The answers to the questions in <see cref="SessionPhase.AwaitingAnswers"/>, in their order.</summary>
/// <param name="Save">The user wants to save the only answer, likewise. Only when the session says that it can be saved.</param>
public sealed record AnswerQuestionsRequest(string SessionId, IReadOnlyList<string> Answers, bool Save = false)
{
    /// <summary>Leaves the answers out, so that no log can hold them.</summary>
    public override string ToString()
    {
        return $"{nameof(AnswerQuestionsRequest)} {{ {nameof(SessionId)} = {SessionId} }}";
    }
}

/// <summary>Saves the password that the user typed in this session for a saved host. The vault has to be open.</summary>
/// <param name="ForAll">Puts it in the place of the saved password that the host refused, for all hosts that use that. Otherwise this host gets one of its own.</param>
public sealed record SaveTypedPasswordRequest(string SessionId, string HostId, bool ForAll = false);

/// <summary>The user does not want to save the password that they typed any more.</summary>
public sealed record ForgetTypedPasswordRequest(string SessionId);

/// <summary>What the user typed. The bytes travel as base64.</summary>
public sealed record WriteRequest(string SessionId, ReadOnlyMemory<byte> Data);

/// <summary>What the user pasted into a serial session, which goes to the device line by line. Answered when it was sent or stopped.</summary>
public sealed record PasteRequest(string SessionId, ReadOnlyMemory<byte> Data);

/// <summary>Sends nothing more of what was pasted.</summary>
public sealed record StopPasteRequest(string SessionId);

/// <summary>Changes the wait after each pasted line, also for a paste that is under way.</summary>
/// <param name="Milliseconds">From 0 to 1000.</param>
public sealed record SetPasteWaitRequest(string SessionId, int Milliseconds);

/// <summary>Tells the interface how far a paste into a serial session is. Only for one that takes a while.</summary>
/// <param name="Progress">Null once it is over. The one before that tells whether all of it was sent.</param>
public sealed record PasteChanged(string SessionId, PasteProgressInfo? Progress);

/// <param name="Sent">The lines that were sent.</param>
/// <param name="Lines">All of them.</param>
public sealed record PasteProgressInfo(int Sent, int Lines);

/// <summary>Interrupts a device that takes no other input. Only for a session that says it can.</summary>
public sealed record SendBreakRequest(string SessionId);

/// <summary>Switches a control line of a serial port. Only for one that the session says it has.</summary>
public sealed record SetControlLineRequest(string SessionId, SerialControlLine Line, bool IsOn);

public enum SerialControlLine
{
    Dtr,
    Rts,
}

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
/// <param name="ControlLines">The control lines that the user can switch, when it is on a serial port that has them, likewise.</param>
/// <param name="Reason">Why it ended, in <see cref="SessionPhase.Ended"/>, or dropped, in <see cref="SessionPhase.WaitingToReconnect"/>. A code, such as <c>closedByHost</c>.</param>
/// <param name="SignInMethods">What the host wants, when it ended because Thirl supports none of it. Names from SSH, such as <c>publickey</c>.</param>
/// <param name="PortGroup">Whose members may use the serial port, when it ended because the user may not and this is known.</param>
/// <param name="OlderAlgorithms">The older algorithms that the host needs, when it ended because the two share none that are allowed. Empty when allowing them would not help, and null when that is not known.</param>
/// <param name="KeyResult">Why the key file or the SSH agent did not sign it in by itself, in <see cref="SessionPhase.AwaitingPassword"/>, <see cref="SessionPhase.AwaitingAnswers"/> and <see cref="SessionPhase.Ended"/>, when it has one. A code, such as <c>refused</c>.</param>
/// <param name="Again">Whether the last answer was wrong, in <see cref="SessionPhase.AwaitingPassphrase"/>, <see cref="SessionPhase.AwaitingPassword"/> and <see cref="SessionPhase.AwaitingAnswers"/>.</param>
/// <param name="SavedPassword">Why the saved password did not sign it in, likewise, when it has one. A code, such as <c>refused</c>.</param>
/// <param name="RefusedPassword">The saved password that the host refused, likewise, also when a typed one was wrong after that.</param>
/// <param name="CanSavePassword">Whether the answer can be saved, in <see cref="SessionPhase.AwaitingAnswers"/>, or whether a password that the user wants to save was accepted, in <see cref="SessionPhase.Connected"/>.</param>
/// <param name="PasswordQuestion">What to decide, in <see cref="SessionPhase.AwaitingSavedPassword"/>.</param>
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
    ControlLinesInfo? ControlLines = null,
    string? Reason = null,
    IReadOnlyList<string>? SignInMethods = null,
    PortGroupInfo? PortGroup = null,
    IReadOnlyList<string>? OlderAlgorithms = null,
    string? KeyResult = null,
    bool? Again = null,
    string? SavedPassword = null,
    RefusedPasswordInfo? RefusedPassword = null,
    bool? CanSavePassword = null,
    PasswordQuestionInfo? PasswordQuestion = null,
    string? Instruction = null,
    IReadOnlyList<HostQuestionInfo>? Questions = null,
    int? Attempt = null,
    int? DelayMilliseconds = null);

/// <summary>A saved password that the user can update.</summary>
/// <param name="Name">What the user calls it.</param>
public sealed record RefusedPasswordInfo(string Id, string Name);

/// <summary>Whether to send a saved password to the host.</summary>
/// <param name="Name">What the user calls it.</param>
/// <param name="Host">Where it would go, with the port.</param>
/// <param name="IsOtherHost">The user neither saved it for this host nor agreed to send it there.</param>
/// <param name="WasRefused">A host refused it.</param>
public sealed record PasswordQuestionInfo(string Name, string Host, bool IsOtherHost, bool WasRefused);

/// <param name="Text">The question, in the words of the host.</param>
/// <param name="IsVisible">Whether the answer may show while the user types it.</param>
public sealed record HostQuestionInfo(string Text, bool IsVisible);

/// <param name="Rts">Null while flow control uses it.</param>
public sealed record ControlLinesInfo(bool Dtr, bool? Rts);

/// <summary>A group of Linux.</summary>
/// <param name="Name">Safe to use in a command.</param>
/// <param name="IsOnlyInSystemFile">Only /usr/lib/group has it, where nobody can be added.</param>
/// <param name="HasUser">The user is a member already, and only has to log in again.</param>
public sealed record PortGroupInfo(string Name, bool IsOnlyInSystemFile, bool HasUser);

public sealed record HostKeyInfo(string Type, string Fingerprint);

/// <param name="Kind">Whether anybody on the way can read the session.</param>
/// <param name="KeyExchange">The method that protects its keys, when it is encrypted.</param>
/// <param name="OlderAlgorithms">The names in SSH of the older algorithms that it relies on, likewise. Empty for most.</param>
public sealed record ProtectionInfo(ProtectionKind Kind, KeyExchangeInfo? KeyExchange = null, IReadOnlyList<string>? OlderAlgorithms = null);

public enum ProtectionKind
{
    Encrypted,
    NotEncrypted,

    /// <summary>A cable from this computer to the device.</summary>
    LocalSerial,
}

/// <param name="Name">The method's name in SSH, such as <c>mlkem768x25519-sha256</c>.</param>
/// <param name="IsPostQuantum">Whether it also protects against a quantum computer.</param>
public sealed record KeyExchangeInfo(string Name, bool IsPostQuantum);

public enum SessionPhase
{
    Connecting,
    AwaitingHostKey,
    HostKeyChanged,

    /// <summary>The user unlocks the vault, or types the password of the host instead.</summary>
    AwaitingUnlock,

    /// <summary>The user decides whether the saved password goes to this host, or types the password of the host instead.</summary>
    AwaitingSavedPassword,

    /// <summary>The user types what opens the key file.</summary>
    AwaitingPassphrase,

    AwaitingPassword,
    AwaitingAnswers,
    Connected,
    WaitingToReconnect,
    Ended,
}
