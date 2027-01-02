using StreamJsonRpc;
using Thirl.Contracts;
using Thirl.Hosts;
using Thirl.Serial;
using Thirl.Sessions;
using Thirl.Ssh;
using Thirl.Vault;

namespace Thirl.Engine;

/// <summary>The calls that the engine answers. It checks each one, although the main process has done so too.</summary>
internal sealed class EngineApi(SessionList sessions, SettingsFile settings, HostListFile hosts, PasswordVault vault, SshAgents agents)
{
    private const int MaxWrite = 1024 * 1024;
    private const int MaxAnswer = 4096;

    /// <summary>In UTF-16, as the vault counts it.</summary>
    private const int MaxMasterPassword = 1024;

    /// <summary>Short, because the user waits for the list.</summary>
    private static readonly TimeSpan _agentLimit = TimeSpan.FromSeconds(5);

    private readonly HostPasswords _hostPasswords = new(hosts, vault);

    [JsonRpcMethod("engine/hello", UseSingleObjectParameterDeserialization = true)]
    public static HelloResponse Hello(HelloRequest request)
    {
        if (request.ProtocolVersion != Protocol.Version)
        {
            throw Refuse(ErrorCodes.VersionMismatch, $"Expected protocol version {Protocol.Version}.");
        }

        var version = typeof(EngineApi).Assembly.GetName().Version?.ToString() ?? "unknown";
        return new HelloResponse(Protocol.Version, version);
    }

    [JsonRpcMethod("session/open", UseSingleObjectParameterDeserialization = true)]
    public OpenSessionResponse OpenSession(OpenSessionRequest request)
    {
        var size = SizeOf(request.Columns, request.Rows);
        var ssh = SshOf(request.PasswordId, request.KeyFile, request.Agent, request.AllowsOlderAlgorithms);
        if (request.Kind != SessionKind.Ssh && ssh != SshSettings.Default)
        {
            throw RefuseValue("Only an SSH host has a way to sign in or older algorithms.");
        }

        AddressProblem? problem;
        Session? session = null;
        switch (request.Kind)
        {
            case SessionKind.Ssh:
                problem = HostAddress.Parse(request.Address, out var host);
                session = host is null ? null : sessions.Open(host, size, ssh);
                break;
            case SessionKind.Telnet:
                problem = TelnetAddress.Parse(request.Address, out var telnetHost);
                session = telnetHost is null ? null : sessions.Open(telnetHost, size);
                break;
            case SessionKind.Serial:
                problem = SerialAddress.Parse(request.Address, SettingsOf(request.Line), out var port);
                session = port is null ? null : sessions.Open(port, size);
                break;
            default:
                throw RefuseValue("The kind of session is not known.");
        }

        return session is null
            ? throw RefuseAddress(problem)
            : new OpenSessionResponse(session.Id);
    }

    /// <summary>The keys of the user's SSH agent, to choose from.</summary>
    [JsonRpcMethod("agent/listKeys")]
    public async Task<ListAgentKeysResponse> ListAgentKeysAsync(CancellationToken cancellationToken)
    {
        var keys = await agents.ListKeysAsync(_agentLimit, cancellationToken);
        return new ListAgentKeysResponse(keys is not null, [.. (keys ?? []).Select(key => new AgentKeyInfo(key.Fingerprint, key.Type, key.Comment))]);
    }

    [JsonRpcMethod("session/answerHostKey", UseSingleObjectParameterDeserialization = true)]
    public void AnswerHostKey(AnswerHostKeyRequest request)
    {
        InState(() => Find(request.SessionId).AnswerHostKey(Messages.ToDecision(request.Answer)));
    }

    [JsonRpcMethod("session/answerPassword", UseSingleObjectParameterDeserialization = true)]
    public void AnswerPassword(AnswerPasswordRequest request)
    {
        if (request.Password.Length > MaxAnswer)
        {
            throw RefuseValue("The password is too long.");
        }

        InState(() => Find(request.SessionId).AnswerPassword(request.Password, request.Save));
    }

    [JsonRpcMethod("session/answerPassphrase", UseSingleObjectParameterDeserialization = true)]
    public void AnswerPassphrase(AnswerPassphraseRequest request)
    {
        if (request.Passphrase.Length > MaxAnswer)
        {
            throw RefuseValue("The passphrase is too long.");
        }

        InState(() => Find(request.SessionId).AnswerPassphrase(request.Passphrase));
    }

    [JsonRpcMethod("session/skipSavedPassword", UseSingleObjectParameterDeserialization = true)]
    public void SkipSavedPassword(SkipSavedPasswordRequest request)
    {
        InState(() => Find(request.SessionId).SkipSavedPassword());
    }

    [JsonRpcMethod("session/useSavedPassword", UseSingleObjectParameterDeserialization = true)]
    public void UseSavedPassword(UseSavedPasswordRequest request)
    {
        InState(() => Find(request.SessionId).UseSavedPassword(request.IsHostConfirmed));
    }

    [JsonRpcMethod("session/answerQuestions", UseSingleObjectParameterDeserialization = true)]
    public void AnswerQuestions(AnswerQuestionsRequest request)
    {
        // JSON can hold null where the contract does not.
        if (request.Answers.Any(answer => answer is null || answer.Length > MaxAnswer))
        {
            throw RefuseValue("An answer is missing or too long.");
        }

        InState(() => Find(request.SessionId).AnswerQuestions(request.Answers, request.Save));
    }

    [JsonRpcMethod("session/saveTypedPassword", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> SaveTypedPasswordAsync(SaveTypedPasswordRequest request, CancellationToken cancellationToken)
    {
        var session = Find(request.SessionId);
        return InStateAsync(() => SaveHostsAsync(async () =>
        {
            using var password = session.ReadPasswordToSave() ?? throw new VaultException(VaultProblem.Unprotected);
            var refused = session.RefusedPassword;
            var (list, passwordId) = request.ForAll
                ? await _hostPasswords.UpdateAsync(request.HostId, session.Address, password, refused, cancellationToken)
                : await _hostPasswords.SaveTypedAsync(request.HostId, session.Address, password, refused, cancellationToken);
            session.AdoptSavedPassword(passwordId);
            return list;
        }));
    }

    [JsonRpcMethod("session/forgetTypedPassword", UseSingleObjectParameterDeserialization = true)]
    public void ForgetTypedPassword(ForgetTypedPasswordRequest request)
    {
        InState(() => Find(request.SessionId).ForgetPasswordToSave());
    }

    [JsonRpcMethod("session/write", UseSingleObjectParameterDeserialization = true)]
    public Task WriteAsync(WriteRequest request, CancellationToken cancellationToken)
    {
        if (request.Data.Length > MaxWrite)
        {
            throw RefuseValue("The input is too long.");
        }

        return InStateAsync(async () =>
        {
            await Find(request.SessionId).WriteAsync(request.Data, cancellationToken);
            return true;
        });
    }

    [JsonRpcMethod("session/paste", UseSingleObjectParameterDeserialization = true)]
    public Task PasteAsync(PasteRequest request)
    {
        if (request.Data.Length > MaxWrite)
        {
            throw RefuseValue("The pasted text is too long.");
        }

        return InStateAsync(async () =>
        {
            await Find(request.SessionId).PasteAsync(request.Data);
            return true;
        });
    }

    [JsonRpcMethod("session/stopPaste", UseSingleObjectParameterDeserialization = true)]
    public Task StopPasteAsync(StopPasteRequest request)
    {
        return InStateAsync(async () =>
        {
            await Find(request.SessionId).StopPasteAsync();
            return true;
        });
    }

    [JsonRpcMethod("session/setPasteWait", UseSingleObjectParameterDeserialization = true)]
    public void SetPasteWait(SetPasteWaitRequest request)
    {
        try
        {
            InState(() => Find(request.SessionId).SetPasteWait(TimeSpan.FromMilliseconds(request.Milliseconds)));
        }
        catch (ArgumentOutOfRangeException)
        {
            throw RefuseValue("The wait is not valid.");
        }
    }

    [JsonRpcMethod("session/sendBreak", UseSingleObjectParameterDeserialization = true)]
    public Task SendBreakAsync(SendBreakRequest request, CancellationToken cancellationToken)
    {
        return InStateAsync(async () =>
        {
            await Find(request.SessionId).SendBreakAsync(cancellationToken);
            return true;
        });
    }

    [JsonRpcMethod("session/setControlLine", UseSingleObjectParameterDeserialization = true)]
    public Task SetControlLineAsync(SetControlLineRequest request, CancellationToken cancellationToken)
    {
        return InStateAsync(async () =>
        {
            await Find(request.SessionId).SetControlLineAsync(Messages.ToLine(request.Line), request.IsOn, cancellationToken);
            return true;
        });
    }

    [JsonRpcMethod("session/resize", UseSingleObjectParameterDeserialization = true)]
    public void Resize(ResizeRequest request)
    {
        Find(request.SessionId).Resize(SizeOf(request.Columns, request.Rows));
    }

    [JsonRpcMethod("session/readOutput", UseSingleObjectParameterDeserialization = true)]
    public Task<OutputBatch> ReadOutputAsync(ReadOutputRequest request, CancellationToken cancellationToken)
    {
        return InStateAsync(async () =>
        {
            var output = await Find(request.SessionId).ReadOutputAsync(cancellationToken);
            return new OutputBatch(output, Completed: output.IsEmpty);
        });
    }

    [JsonRpcMethod("session/reconnectNow", UseSingleObjectParameterDeserialization = true)]
    public void ReconnectNow(ReconnectNowRequest request)
    {
        InState(() => Find(request.SessionId).ReconnectNow());
    }

    [JsonRpcMethod("session/stopRetrying", UseSingleObjectParameterDeserialization = true)]
    public void StopRetrying(StopRetryingRequest request)
    {
        InState(() => Find(request.SessionId).StopRetrying());
    }

    [JsonRpcMethod("session/close", UseSingleObjectParameterDeserialization = true)]
    public async Task CloseAsync(CloseSessionRequest request)
    {
        if (!await sessions.CloseAsync(request.SessionId))
        {
            throw UnknownSession();
        }
    }

    [JsonRpcMethod("serial/listPorts")]
    public static async Task<ListPortsResponse> ListPortsAsync(CancellationToken cancellationToken)
    {
        return new ListPortsResponse(await Task.Run(SerialTransport.ListPorts, cancellationToken));
    }

    [JsonRpcMethod("hosts/read")]
    public async Task<ReadHostsResponse> ReadHostsAsync(CancellationToken cancellationToken)
    {
        try
        {
            var (list, passwordsRemovedFrom, areStillInFile) = await hosts.ReadAsync(cancellationToken);
            var info = Messages.ToInfo(list);
            return new ReadHostsResponse(info.Hosts, info.Folders ?? [], IsDamaged: false, passwordsRemovedFrom, areStillInFile);
        }
        catch (FormatException)
        {
            return new ReadHostsResponse([], [], IsDamaged: true, [], ArePasswordsStillInFile: false);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            throw Refuse(ErrorCodes.HostsUnavailable, "The hosts cannot be read.");
        }
    }

    [JsonRpcMethod("hosts/add", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> AddHostAsync(AddHostRequest request, CancellationToken cancellationToken)
    {
        var details = DetailsOf(request.Name, request.Kind, request.Address, request.Line, request.Notes, request.FolderId, SshOf(request.PasswordId, request.KeyFile, request.Agent, request.AllowsOlderAlgorithms));
        var newPassword = NewPasswordOf(details.Ssh, request.NewPassword, request.PasswordName);
        return SaveHostsAsync(() => _hostPasswords.AddAsync(details, newPassword, cancellationToken));
    }

    [JsonRpcMethod("hosts/change", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> ChangeHostAsync(ChangeHostRequest request, CancellationToken cancellationToken)
    {
        var details = DetailsOf(request.Name, request.Kind, request.Address, request.Line, request.Notes, request.FolderId, SshOf(request.PasswordId, request.KeyFile, request.Agent, request.AllowsOlderAlgorithms));
        var newPassword = NewPasswordOf(details.Ssh, request.NewPassword, request.PasswordName);
        return SaveHostsAsync(() => _hostPasswords.ChangeAsync(request.Id, details, newPassword, cancellationToken));
    }

    [JsonRpcMethod("hosts/delete", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> DeleteHostAsync(DeleteHostRequest request, CancellationToken cancellationToken)
    {
        return ChangeHostsAsync(list => list.Delete(request.Id), cancellationToken);
    }

    [JsonRpcMethod("hosts/addFolder", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> AddFolderAsync(AddFolderRequest request, CancellationToken cancellationToken)
    {
        return ChangeHostsAsync(list => Accept(list.AddFolder(request.Name, request.ParentId, out var changed), changed), cancellationToken, startAgain: true);
    }

    [JsonRpcMethod("hosts/renameFolder", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> RenameFolderAsync(RenameFolderRequest request, CancellationToken cancellationToken)
    {
        return ChangeHostsAsync(list => Accept(list.RenameFolder(request.Id, request.Name, out var changed), changed), cancellationToken);
    }

    [JsonRpcMethod("hosts/moveFolder", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> MoveFolderAsync(MoveFolderRequest request, CancellationToken cancellationToken)
    {
        return ChangeHostsAsync(list => Accept(list.MoveFolder(request.Id, request.ParentId, out var changed), changed), cancellationToken);
    }

    [JsonRpcMethod("hosts/deleteFolder", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> DeleteFolderAsync(DeleteFolderRequest request, CancellationToken cancellationToken)
    {
        return ChangeHostsAsync(list => Accept(list.DeleteFolder(request.Id, request.Hosts, request.Folders, out var changed), changed), cancellationToken);
    }

    [JsonRpcMethod("vault/read")]
    public async Task<ReadVaultResponse> ReadVaultAsync(CancellationToken cancellationToken)
    {
        return new ReadVaultResponse(Messages.ToPhase(await vault.ReadStateAsync(cancellationToken)));
    }

    [JsonRpcMethod("vault/create", UseSingleObjectParameterDeserialization = true)]
    public Task CreateVaultAsync(CreateVaultRequest request, CancellationToken cancellationToken)
    {
        CheckMasterPassword(request.MasterPassword);
        return UseVaultAsync(() => vault.CreateAsync(request.MasterPassword, cancellationToken));
    }

    [JsonRpcMethod("vault/unlock", UseSingleObjectParameterDeserialization = true)]
    public Task UnlockVaultAsync(UnlockVaultRequest request, CancellationToken cancellationToken)
    {
        CheckMasterPassword(request.MasterPassword);
        return UseVaultAsync(() => vault.UnlockAsync(request.MasterPassword, cancellationToken));
    }

    [JsonRpcMethod("vault/listPasswords")]
    public async Task<ListPasswordsResponse> ListPasswordsAsync(CancellationToken cancellationToken)
    {
        IReadOnlyList<SavedPassword> passwords = [];
        await UseVaultAsync(async () => passwords = await vault.ListAsync(cancellationToken));
        return new ListPasswordsResponse([.. passwords.Select(password => new SavedPasswordInfo(password.Id, password.Name, password.WasRefused))]);
    }

    [JsonRpcMethod("vault/changeMasterPassword", UseSingleObjectParameterDeserialization = true)]
    public Task ChangeMasterPasswordAsync(ChangeMasterPasswordRequest request, CancellationToken cancellationToken)
    {
        CheckMasterPassword(request.Current);
        CheckMasterPassword(request.Wanted);
        return UseVaultAsync(() => vault.ChangeMasterPasswordAsync(request.Current, request.Wanted, cancellationToken));
    }

    [JsonRpcMethod("vault/renamePassword", UseSingleObjectParameterDeserialization = true)]
    public Task RenamePasswordAsync(RenamePasswordRequest request, CancellationToken cancellationToken)
    {
        CheckPasswordName(request.Name);
        return UseVaultAsync(() => vault.RenameAsync(request.Id, request.Name.Trim(), cancellationToken));
    }

    [JsonRpcMethod("vault/replacePassword", UseSingleObjectParameterDeserialization = true)]
    public Task ReplacePasswordAsync(ReplacePasswordRequest request, CancellationToken cancellationToken)
    {
        CheckNewPassword(request.Password);
        return UseVaultAsync(async () =>
        {
            using var password = Secret.Of(request.Password);
            await vault.ReplaceAsync(request.Id, password, cancellationToken);
        });
    }

    [JsonRpcMethod("vault/deletePassword", UseSingleObjectParameterDeserialization = true)]
    public Task<HostListInfo> DeletePasswordAsync(DeletePasswordRequest request, CancellationToken cancellationToken)
    {
        return SaveHostsAsync(() => _hostPasswords.DeleteAsync(request.Id, request.Hosts, cancellationToken));
    }

    [JsonRpcMethod("settings/read")]
    public Task<ReadSettingsResponse> ReadSettingsAsync(CancellationToken cancellationToken)
    {
        return settings.ReadAsync(cancellationToken);
    }

    [JsonRpcMethod("settings/change", UseSingleObjectParameterDeserialization = true)]
    public async Task ChangeSettingsAsync(ChangeSettingsRequest request, CancellationToken cancellationToken)
    {
        try
        {
            // Refuses a value that is out of range at once, and then nothing changes.
            var saving = settings.ChangeAsync(request, cancellationToken);
            if (request.KeepPasswords is { } keepPasswords)
            {
                // Without waiting, because saving can fail.
                sessions.KeepPasswords(keepPasswords);
            }

            await saving;
        }
        catch (ArgumentException error)
        {
            throw RefuseValue(error.Message);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            throw Refuse(ErrorCodes.SettingsUnavailable, "The settings cannot be saved.");
        }
    }

    private Session Find(string sessionId)
    {
        return sessions.TryGet(sessionId, out var session) ? session : throw UnknownSession();
    }

    private Task<HostListInfo> ChangeHostsAsync(Func<HostList, HostList> change, CancellationToken cancellationToken, bool startAgain = false)
    {
        return SaveHostsAsync(() => hosts.ChangeAsync(change, cancellationToken, startAgain));
    }

    private static async Task<HostListInfo> SaveHostsAsync(Func<Task<HostList>> save)
    {
        try
        {
            return Messages.ToInfo(await save());
        }
        catch (VaultException error)
        {
            throw RefuseVault(error);
        }
        catch (HostChangedException error)
        {
            throw Refuse(ErrorCodes.HostChanged, error.Message);
        }
        catch (Exception error) when (error is KeyNotFoundException or FormatException)
        {
            // A damaged list counts as an empty one.
            throw Refuse(ErrorCodes.UnknownHost, "There is no such host or folder.");
        }
        catch (ArgumentException error)
        {
            throw RefuseValue(error.Message);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            throw Refuse(ErrorCodes.HostsUnavailable, "The hosts cannot be saved.");
        }
    }

    private static async Task UseVaultAsync(Func<Task> use)
    {
        try
        {
            await use();
        }
        catch (VaultException error)
        {
            throw RefuseVault(error);
        }
    }

    private static void CheckMasterPassword(string masterPassword)
    {
        if (masterPassword.Length > MaxMasterPassword)
        {
            throw RefuseValue("The master password is too long.");
        }
    }

    /// <param name="ssh">What the host is to have. A saved password or a key rules out a new password.</param>
    /// <param name="password">The new one.</param>
    /// <param name="name">What to call the new one.</param>
    private static NewPassword? NewPasswordOf(SshSettings ssh, string? password, string? name)
    {
        if (password is not null && (ssh.PasswordId is not null || ssh.UsesKey))
        {
            throw RefuseValue("A host has one way to sign in.");
        }

        if (password is null)
        {
            return name is null ? null : throw RefuseValue("There is no password for this name.");
        }

        CheckNewPassword(password);
        if (name is not null)
        {
            CheckPasswordName(name);
        }

        return new NewPassword(password, name?.Trim());
    }

    private static void CheckNewPassword(string password)
    {
        if (password.Length is 0 or > MaxAnswer)
        {
            throw RefuseValue("The password is empty or too long.");
        }
    }

    private static void CheckPasswordName(string name)
    {
        if (!PasswordVault.IsName(name))
        {
            throw RefuseValue("The name of the password is not valid.");
        }
    }

    private static LocalRpcException RefuseVault(VaultException error)
    {
        return Refuse(Messages.ToCode(error.Problem), error.Message);
    }

    private static HostDetails DetailsOf(string name, SessionKind kind, string address, LineSettingsInfo? line, string notes, string? folderId, SshSettings ssh)
    {
        try
        {
            var problem = Messages.ToDetails(name, kind, address, line, notes, folderId, ssh, out var details);
            return details ?? throw RefuseAddress(problem);
        }
        catch (ArgumentException error)
        {
            throw RefuseValue(error.Message);
        }
    }

    private static SshSettings SshOf(string? passwordId, string? keyFile, AgentChoiceInfo? agent, bool allowsOlderAlgorithms)
    {
        try
        {
            return Messages.ToSsh(passwordId, keyFile, agent, allowsOlderAlgorithms);
        }
        catch (ArgumentException error)
        {
            throw RefuseValue(error.Message);
        }
    }

    private static LocalRpcException RefuseAddress(AddressProblem? problem)
    {
        return Refuse(Messages.ToCode(problem ?? AddressProblem.InvalidHost), "The address is not valid.");
    }

    /// <summary>The changed list, unless there was a problem.</summary>
    private static HostList Accept(FolderProblem? problem, HostList? changed)
    {
        return changed ?? throw Refuse(Messages.ToCode(problem.GetValueOrDefault()), "This cannot be done with the folder.");
    }

    private static LineSettings SettingsOf(LineSettingsInfo? line)
    {
        try
        {
            return Messages.ToSettings(line ?? throw RefuseValue("The settings of the serial line are missing."));
        }
        catch (ArgumentOutOfRangeException)
        {
            throw RefuseValue("The settings of the serial line are not valid.");
        }
    }

    private static TerminalSize SizeOf(int columns, int rows)
    {
        try
        {
            return new TerminalSize(columns, rows);
        }
        catch (ArgumentOutOfRangeException)
        {
            throw RefuseValue("The size is not valid.");
        }
    }

    private static void InState(Action call)
    {
        try
        {
            call();
        }
        catch (WrongStateException error)
        {
            throw Refuse(ErrorCodes.WrongState, error.Message);
        }
    }

    private static async Task<T> InStateAsync<T>(Func<Task<T>> call)
    {
        try
        {
            return await call();
        }
        catch (WrongStateException error)
        {
            throw Refuse(ErrorCodes.WrongState, error.Message);
        }
    }

    private static LocalRpcException UnknownSession()
    {
        return Refuse(ErrorCodes.UnknownSession, "There is no such session.");
    }

    private static LocalRpcException RefuseValue(string message)
    {
        return Refuse((int)StreamJsonRpc.Protocol.JsonRpcErrorCode.InvalidParams, message);
    }

    private static LocalRpcException Refuse(int code, string message)
    {
        return new LocalRpcException(message) { ErrorCode = code };
    }
}
