using System.Text.Json;
using Thirl.Contracts;
using Thirl.Hosts;
using Thirl.Sessions;
using Thirl.Vault;

namespace Thirl.Engine;

/// <summary>Turns what the engine knows into messages, and back.</summary>
internal static class Messages
{
    public static SessionChanged ToChange(string sessionId, SessionStatus status)
    {
        return status switch
        {
            SessionStatus.Connecting => new(sessionId, SessionPhase.Connecting),
            SessionStatus.AwaitingHostKey(var key) => new(sessionId, SessionPhase.AwaitingHostKey, HostKey: ToInfo(key)),
            SessionStatus.HostKeyChanged(var key, var trusted) => new(sessionId, SessionPhase.HostKeyChanged, HostKey: ToInfo(key), TrustedKeys: [.. trusted.Select(ToInfo)]),
            SessionStatus.AwaitingUnlock => new(sessionId, SessionPhase.AwaitingUnlock),
            SessionStatus.AwaitingSavedPassword(var question) => new(
                sessionId,
                SessionPhase.AwaitingSavedPassword,
                PasswordQuestion: new PasswordQuestionInfo(question.Name, question.Host.ToString(), question.IsOtherHost, question.WasRefused)),
            SessionStatus.AwaitingPassphrase(var again) => new(sessionId, SessionPhase.AwaitingPassphrase, Again: again),
            SessionStatus.AwaitingPassword(var again, var saved, var refused, var key) => new(sessionId, SessionPhase.AwaitingPassword, KeyResult: ToCode(key), Again: again, SavedPassword: ToCode(saved), RefusedPassword: refused is null ? null : new RefusedPasswordInfo(refused.Id, refused.Name)),
            SessionStatus.AwaitingAnswers(var asked, var canSave, var saved, var refused, var key) => new(
                sessionId,
                SessionPhase.AwaitingAnswers,
                KeyResult: ToCode(key),
                Again: asked.Again,
                SavedPassword: ToCode(saved),
                RefusedPassword: refused is null ? null : new RefusedPasswordInfo(refused.Id, refused.Name),
                CanSavePassword: canSave,
                Instruction: asked.Instruction,
                Questions: [.. asked.Questions.Select(question => new HostQuestionInfo(question.Text, question.IsVisible))]),
            SessionStatus.Connected(var protection, var canBreak, var lines, var canSavePassword) => new(
                sessionId,
                SessionPhase.Connected,
                Protection: ToInfo(protection),
                CanBreak: canBreak,
                ControlLines: lines is null ? null : new ControlLinesInfo(lines.Dtr, lines.Rts),
                CanSavePassword: canSavePassword),
            SessionStatus.WaitingToReconnect(var reason, var attempt, var delay) => new(
                sessionId,
                SessionPhase.WaitingToReconnect,
                Reason: ToCode(reason),
                Attempt: attempt,
                DelayMilliseconds: (int)delay.TotalMilliseconds),
            SessionStatus.Ended(var reason, var methods, var group, var older, var key) => new(
                sessionId,
                SessionPhase.Ended,
                Reason: ToCode(reason),
                SignInMethods: methods,
                PortGroup: group is null ? null : new PortGroupInfo(group.Name, group.IsOnlyInSystemFile, group.HasUser),
                OlderAlgorithms: older,
                KeyResult: ToCode(key)),
            _ => throw new ArgumentOutOfRangeException(nameof(status), status, "Unknown status."),
        };
    }

    public static PasteChanged ToChange(string sessionId, PasteProgress? progress)
    {
        return new PasteChanged(sessionId, progress is null ? null : new PasteProgressInfo(progress.Sent, progress.Lines));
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
            AddressProblem.InvalidSerialPort => ErrorCodes.InvalidSerialPort,
            AddressProblem.PasswordInAddress => ErrorCodes.PasswordInAddress,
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

    /// <exception cref="ArgumentOutOfRangeException">A number is out of its range.</exception>
    public static LineSettings ToSettings(LineSettingsInfo line)
    {
        var parity = line.Parity switch
        {
            LineParity.None => Parity.None,
            LineParity.Odd => Parity.Odd,
            LineParity.Even => Parity.Even,
            _ => throw new ArgumentOutOfRangeException(nameof(line), line.Parity, "Unknown parity."),
        };
        var flowControl = line.FlowControl switch
        {
            LineFlowControl.None => FlowControl.None,
            LineFlowControl.RtsCts => FlowControl.RtsCts,
            LineFlowControl.XonXoff => FlowControl.XonXoff,
            _ => throw new ArgumentOutOfRangeException(nameof(line), line.FlowControl, "Unknown flow control."),
        };
        return new LineSettings(line.BaudRate, line.DataBits, parity, line.StopBits, flowControl, line.Dtr, line.Rts, TimeSpan.FromMilliseconds(line.PasteWaitMilliseconds));
    }

    public static ControlLine ToLine(SerialControlLine line)
    {
        return line switch
        {
            SerialControlLine.Dtr => ControlLine.Dtr,
            SerialControlLine.Rts => ControlLine.Rts,
            _ => throw new ArgumentOutOfRangeException(nameof(line), line, "Unknown line."),
        };
    }

    /// <returns>What is wrong with the address, or null when nothing is.</returns>
    /// <exception cref="ArgumentException">Something else is wrong.</exception>
    public static AddressProblem? ToDetails(string name, SessionKind kind, string address, LineSettingsInfo? line, string notes, string? folderId, SshSettings ssh, out HostDetails? details)
    {
        var hostKind = kind switch
        {
            SessionKind.Ssh => HostKind.Ssh,
            SessionKind.Telnet => HostKind.Telnet,
            SessionKind.Serial => HostKind.Serial,
            _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown kind."),
        };
        return HostDetails.Create(name, hostKind, address, line is null ? null : ToSettings(line), notes, folderId, ssh, out details);
    }

    /// <exception cref="ArgumentException">One of them is not valid, or there is more than one way to sign in.</exception>
    public static SshSettings ToSsh(string? passwordId, string? keyFile, AgentChoiceInfo? agent, bool allowsOlderAlgorithms)
    {
        return new SshSettings(passwordId, keyFile, agent is null ? null : new AgentChoice(agent.Key), allowsOlderAlgorithms);
    }

    public static HostListInfo ToInfo(HostList list)
    {
        return new HostListInfo([.. list.Hosts.Select(ToInfo)], [.. list.Folders.Select(folder => new FolderInfo(folder.Id, folder.Name, folder.ParentId))]);
    }

    public static int ToCode(FolderProblem problem)
    {
        return problem switch
        {
            FolderProblem.NameTaken => ErrorCodes.FolderNameTaken,
            FolderProblem.TooDeep => ErrorCodes.FolderTooDeep,
            FolderProblem.InsideItself => ErrorCodes.FolderInsideItself,
            FolderProblem.HoldsSomethingElse => ErrorCodes.FolderChanged,
            _ => throw new ArgumentOutOfRangeException(nameof(problem), problem, "Unknown problem."),
        };
    }

    private static SavedHostInfo ToInfo(SavedHost host)
    {
        var details = host.Details;
        var kind = details.Kind switch
        {
            HostKind.Ssh => SessionKind.Ssh,
            HostKind.Telnet => SessionKind.Telnet,
            HostKind.Serial => SessionKind.Serial,
            _ => throw new ArgumentOutOfRangeException(nameof(host), details.Kind, "Unknown kind."),
        };
        return new SavedHostInfo(host.Id, details.Name, kind, details.Address, details.Notes, details.Line is null ? null : ToInfo(details.Line), details.FolderId, details.Ssh.PasswordId, details.Ssh.KeyFile, details.Ssh.Agent is { } agent ? new AgentChoiceInfo(agent.Fingerprint) : null, details.Ssh.AllowsOlderAlgorithms);
    }

    private static LineSettingsInfo ToInfo(LineSettings line)
    {
        var parity = line.Parity switch
        {
            Parity.None => LineParity.None,
            Parity.Odd => LineParity.Odd,
            Parity.Even => LineParity.Even,
            _ => throw new ArgumentOutOfRangeException(nameof(line), line.Parity, "Unknown parity."),
        };
        var flowControl = line.FlowControl switch
        {
            FlowControl.None => LineFlowControl.None,
            FlowControl.RtsCts => LineFlowControl.RtsCts,
            FlowControl.XonXoff => LineFlowControl.XonXoff,
            _ => throw new ArgumentOutOfRangeException(nameof(line), line.FlowControl, "Unknown flow control."),
        };
        return new LineSettingsInfo(line.BaudRate, line.DataBits, parity, line.StopBits, flowControl, line.Dtr, line.Rts, (int)line.PasteWait.TotalMilliseconds);
    }

    public static VaultPhase ToPhase(VaultState state)
    {
        return state switch
        {
            VaultState.None => VaultPhase.None,
            VaultState.Closed => VaultPhase.Closed,
            VaultState.Open => VaultPhase.Open,
            VaultState.Damaged => VaultPhase.Damaged,
            VaultState.Newer => VaultPhase.Newer,
            VaultState.Unavailable => VaultPhase.Unavailable,
            _ => throw new ArgumentOutOfRangeException(nameof(state), state, "Unknown state."),
        };
    }

    public static int ToCode(VaultProblem problem)
    {
        return problem switch
        {
            VaultProblem.Closed => ErrorCodes.VaultClosed,
            VaultProblem.Missing => ErrorCodes.VaultMissing,
            VaultProblem.AlreadyThere => ErrorCodes.VaultAlreadyThere,
            VaultProblem.Damaged => ErrorCodes.VaultDamaged,
            VaultProblem.Newer => ErrorCodes.VaultNewer,
            VaultProblem.Unavailable => ErrorCodes.VaultUnavailable,
            VaultProblem.WrongMasterPassword => ErrorCodes.WrongMasterPassword,
            VaultProblem.MasterPasswordTooShort => ErrorCodes.MasterPasswordTooShort,
            VaultProblem.Unprotected => ErrorCodes.VaultUnprotected,
            VaultProblem.NotEnoughMemory => ErrorCodes.NotEnoughMemory,
            VaultProblem.Busy => ErrorCodes.VaultBusy,
            VaultProblem.Full => ErrorCodes.VaultFull,
            VaultProblem.NameTaken => ErrorCodes.PasswordNameTaken,
            VaultProblem.UnknownPassword => ErrorCodes.UnknownPassword,
            _ => throw new ArgumentOutOfRangeException(nameof(problem), problem, "Unknown problem."),
        };
    }

    /// <summary>The name of a value of an enumeration, as the interface has it.</summary>
    private static string? ToCode<T>(T? value)
        where T : struct, Enum
    {
        return value is null ? null : JsonNamingPolicy.CamelCase.ConvertName($"{value}");
    }

    private static string ToCode(EndReason reason)
    {
        return JsonNamingPolicy.CamelCase.ConvertName(reason.ToString());
    }

    private static ProtectionInfo ToInfo(Protection protection)
    {
        return protection switch
        {
            Protection.Encrypted(var method, var older) => new(ProtectionKind.Encrypted, new KeyExchangeInfo(method.Name, method.IsPostQuantum), older),
            Protection.NotEncrypted => new(ProtectionKind.NotEncrypted),
            Protection.LocalSerial => new(ProtectionKind.LocalSerial),
            _ => throw new ArgumentOutOfRangeException(nameof(protection), protection, "Unknown protection."),
        };
    }

    private static HostKeyInfo ToInfo(HostKey key)
    {
        return new HostKeyInfo(key.Type, key.Fingerprint);
    }
}
