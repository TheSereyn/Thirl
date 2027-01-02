using System.Diagnostics.CodeAnalysis;
using System.Text;

namespace Thirl.Sessions;

/// <summary>Connects a session over SSH. It checks the host's key, and signs the user in.</summary>
internal sealed class SshLink(Session session, ISshTransport transport, TrustedHosts trustedHosts, PasswordKeeping passwords, SessionSavedPassword saved, HostAddress address, SshSettings settings) : ILink
{
    private readonly Lock _lock = new();
    private readonly SessionPassword _password = new(passwords);
    private readonly SessionPassword _passphrase = new(passwords);
    private readonly PasswordToSave _toSave = new(passwords.Guard);
    private TaskCompletionSource<HostKeyDecision>? _hostKeyAnswer;
    private bool _hostKeyChanged;
    private TaskCompletionSource<Typed>? _passwordAnswer;
    private TaskCompletionSource<string>? _passphraseAnswer;
    private TaskCompletionSource<TypedAnswers>? _answers;
    private int _questionCount;

    /// <summary>The questions are only for the password, so the user can save the answer.</summary>
    private bool _canSaveAnswer;

    /// <summary>The host began this connection by asking for the password as a question, so it does so again after a refusal.</summary>
    private bool _startsWithPassword;

    /// <summary>
    /// Set while the user decides about the saved password. Completes with whether to use it, or else the user types the
    /// password of the host.
    /// </summary>
    private TaskCompletionSource<bool>? _useSaved;

    /// <summary>What the user decides about it. Null while it waits for the master password, because then only unlocking helps.</summary>
    private SavedPasswordQuestion? _savedQuestion;

    /// <summary>The user chose to type once, and is not asked about the saved password again.</summary>
    private volatile bool _isSkipped;

    /// <summary>The host asked something on this connection already.</summary>
    private bool _hasAsked;

    /// <summary>What the host asked last was a question, and not for the password as such. It judges all answers together.</summary>
    private bool _isAnswering;

    /// <summary>The user answered on this connection already. A refusal is then about that, and not about the saved password.</summary>
    private bool _hasTyped;

    /// <summary>What came of the user's key on this connection. Null until that is known.</summary>
    private KeyResult? _keyResult;

    /// <summary>The user answered a question that came with that result, so they know it.</summary>
    private bool _knowsKeyResult;

    /// <summary>The key that the host has to show when the session connects again.</summary>
    private HostKey? _accepted;

    /// <summary>The user's decision on the host's key.</summary>
    public void AnswerHostKey(HostKeyDecision decision)
    {
        lock (_lock)
        {
            if (decision != HostKeyDecision.Cancel && (decision == HostKeyDecision.Replace) != _hostKeyChanged)
            {
                throw new WrongStateException("This is not an answer to the question about the key.");
            }

            Answer(ref _hostKeyAnswer, decision);
        }
    }

    public HostAddress Address => address;

    /// <summary>The user typed a password that the host accepted, and wants to save it.</summary>
    public bool CanSavePassword => _toSave.IsReady;

    public Secret? ReadPasswordToSave()
    {
        return _toSave.Read();
    }

    public void ForgetPasswordToSave()
    {
        _toSave.Forget();
    }

    /// <summary>The saved password that the host refused.</summary>
    public SavedPasswordVersion? RefusedPassword => saved.Refused;

    public void AdoptSavedPassword(string id)
    {
        _toSave.Forget();
        saved.Adopt(id);

        // The user would rather type than use the one before, not this one.
        _isSkipped = false;
    }

    public void AnswerPassword(string password, bool save)
    {
        Answer(ref _passwordAnswer, new Typed(password, save));
    }

    public void AnswerPassphrase(string passphrase)
    {
        Answer(ref _passphraseAnswer, passphrase);
    }

    /// <summary>What came of the user's key in the last attempt to connect, when it did not sign the user in by itself and they do not know yet.</summary>
    public KeyResult? KeyResult => _knowsKeyResult ? null : _keyResult;

    /// <summary>The user's answers to the host's questions, in their order.</summary>
    public void AnswerQuestions(IReadOnlyList<string> answers, bool save)
    {
        lock (_lock)
        {
            if (save && !_canSaveAnswer)
            {
                throw new WrongStateException("Only the answer to a question for the password can be saved.");
            }

            if (answers.Count != _questionCount)
            {
                throw new WrongStateException("Each question needs one answer.");
            }

            Answer(ref _answers, new TypedAnswers(answers, save));
        }
    }

    /// <summary>The user types the password of the host, instead of unlocking or using the saved one.</summary>
    public void SkipSavedPassword()
    {
        Answer(ref _useSaved, false);
    }

    /// <summary>The user wants the saved password sent to this host.</summary>
    /// <param name="isHostConfirmed">Whether the user agreed to the host outside the page.</param>
    public void UseSavedPassword(bool isHostConfirmed)
    {
        lock (_lock)
        {
            if (_savedQuestion is not { } question)
            {
                throw new WrongStateException("The session did not ask whether to use the saved password.");
            }

            if (question.IsOtherHost && !isHostConfirmed)
            {
                throw new WrongStateException("The user did not confirm the host.");
            }

            Answer(ref _useSaved, true);
        }
    }

    /// <summary>Forgets what signs the session in again after a drop, also the passphrase of a key.</summary>
    public void ForgetPassword()
    {
        _password.Forget();
        _passphrase.Forget();
    }

    /// <summary>Also a host that closed the connection, because the shell did not end.</summary>
    public bool IsDrop(EndReason reason)
    {
        return reason is EndReason.ConnectionLost or EndReason.ClosedByHost;
    }

    public void StartReconnecting()
    {
        _password.AllowOffer();
        _passphrase.AllowOffer();
        saved.AllowOffer();
    }

    public void AttemptFailed()
    {
        _password.ForgetIfOffered();
        _passphrase.ForgetIfOffered();
    }

    public void Dispose()
    {
        _toSave.Dispose();
        _password.Dispose();
        _passphrase.Dispose();
    }

    /// <summary>
    /// Connects once to a trusted host. Otherwise it connects twice. The first attempt only learns the key,
    /// so that no connection is held open while the user thinks. The second accepts exactly that key.
    /// </summary>
    public async Task<IShell> ConnectAsync(CancellationToken cancellationToken)
    {
        session.Change(new SessionStatus.Connecting());
        var trusted = await trustedHosts.KeysOfAsync(address, cancellationToken);
        HostKey? offered = null;
        try
        {
            return await OpenAsync(trusted, key =>
            {
                offered = key;
                if (!trusted.Contains(key))
                {
                    return false;
                }

                _accepted = key;
                return true;
            }, cancellationToken);
        }
        catch (HostKeyRefusedException) when (offered is not null)
        {
            // Below, because the user decides.
        }

        await DecideAsync(offered, trusted, cancellationToken);
        session.Change(new SessionStatus.Connecting());
        _accepted = offered;
        return await OpenAsync([offered], key => key == offered, cancellationToken);
    }

    /// <summary>Connects again to the host with the key that was accepted before, also when it is not a trusted one.</summary>
    public Task<IShell> ReconnectAsync(CancellationToken cancellationToken)
    {
        var accepted = _accepted ?? throw new InvalidOperationException("The session was never connected.");
        return OpenAsync([accepted], key => key == accepted, cancellationToken);
    }

    /// <summary>Asks the user about a key that is not trusted. Returns only when Thirl may connect to it.</summary>
    private async Task DecideAsync(HostKey offered, IReadOnlyList<HostKey> trusted, CancellationToken cancellationToken)
    {
        while (true)
        {
            var decision = await AskAboutKeyAsync(offered, trusted, cancellationToken);
            if (decision is HostKeyDecision.Trust or HostKeyDecision.Replace)
            {
                await trustedHosts.TrustAsync(address, offered, shown: trusted, cancellationToken);
            }

            // Another window can have trusted a key while the user was thinking. Then the answer was to a
            // question that no longer holds, so ask about what is trusted now.
            var now = await trustedHosts.KeysOfAsync(address, cancellationToken);
            if (now.Contains(offered) || (decision == HostKeyDecision.Once && now.SequenceEqual(trusted)))
            {
                return;
            }

            trusted = now;
        }
    }

    private async Task<HostKeyDecision> AskAboutKeyAsync(HostKey offered, IReadOnlyList<HostKey> trusted, CancellationToken cancellationToken)
    {
        var changed = trusted.Count > 0;
        lock (_lock)
        {
            _hostKeyChanged = changed;
        }

        SessionStatus question = changed ? new SessionStatus.HostKeyChanged(offered, trusted) : new SessionStatus.AwaitingHostKey(offered);
        var decision = await AskAsync(ref _hostKeyAnswer, question, cancellationToken);
        if (decision == HostKeyDecision.Cancel)
        {
            if (changed)
            {
                throw new HostKeyRefusedException("The user kept the host blocked.");
            }

            await session.CancelAsync();
            cancellationToken.ThrowIfCancellationRequested();
        }

        return decision;
    }

    private async Task<IShell> OpenAsync(IReadOnlyList<HostKey> preferred, Func<HostKey, bool> acceptHostKey, CancellationToken cancellationToken)
    {
        saved.Start();
        _toSave.Start();
        _startsWithPassword = false;
        _hasAsked = false;
        _isAnswering = false;
        _hasTyped = false;
        _keyResult = null;
        _knowsKeyResult = false;
        KeyRequest? key = settings switch
        {
            { KeyFile: { } path } => new KeyFileRequest(path, AskPassphraseAsync, SetKeyResult),
            { Agent: { } choice } => new AgentRequest(choice, SetKeyResult),
            _ => null,
        };
        List<string> types = [.. preferred.Select(key => key.Type)];
        try
        {
            var shell = await transport.OpenAsync(new ConnectRequest(address, session.Size, types, key, settings.AllowsOlderAlgorithms, acceptHostKey, AskPasswordAsync, AskQuestionsAsync, Refuse), cancellationToken);
            saved.Accept();
            _toSave.Accept();
            return shell;
        }
        finally
        {
            await saved.FinishAsync();
        }
    }

    /// <summary>The host refused what it got last.</summary>
    private void Refuse()
    {
        saved.Refuse();
        _toSave.Refuse();
    }

    /// <summary>The host goes on to another way to sign in, so it took what it got before.</summary>
    private void Pass()
    {
        saved.GiveOther();
        _toSave.Pass();
    }

    /// <summary>The password that worked before, or else the saved one, or else the one that the user types now.</summary>
    [SuppressMessage("Reliability", "CA2000", Justification = "The transport disposes the password.")]
    private async Task<Secret> AskPasswordAsync(bool again, CancellationToken cancellationToken)
    {
        Pass();
        _isAnswering = false;
        if (again)
        {
            _password.Forget();
        }
        else if (await _password.TakeAsync(cancellationToken) is { } kept)
        {
            return kept;
        }

        var (password, problem, _, _) = await TakeSavedAsync(cancellationToken);
        return password ?? await AskUserPasswordAsync(again, again && _hasTyped ? null : problem, cancellationToken);
    }

    /// <summary>The saved password, after the user has unlocked it and agreed to send it, if need be.</summary>
    private async Task<SavedPasswordAnswer> TakeSavedAsync(CancellationToken cancellationToken)
    {
        while (!_isSkipped)
        {
            var answer = await saved.TakeAsync(cancellationToken);
            if (answer.Problem == SavedPasswordProblem.Closed)
            {
                await WaitUntilOpenAsync(cancellationToken);
                if (_isSkipped)
                {
                    return answer;
                }
            }
            else if (answer.Question is { } question)
            {
                _isSkipped = !await AskAboutSavedAsync(new SessionStatus.AwaitingSavedPassword(question), cancellationToken);
                if (_isSkipped)
                {
                    saved.Decline(answer);
                }

                var problem = _isSkipped ? null : await saved.AllowAsync(question, cancellationToken);
                session.Change(new SessionStatus.Connecting());
                if (problem is not (null or SavedPasswordProblem.Closed))
                {
                    return new SavedPasswordAnswer(null, problem);
                }
            }
            else
            {
                return answer;
            }
        }

        // Not even a look at it, because another tab can have unlocked or allowed it by now.
        return new SavedPasswordAnswer(null);
    }

    /// <summary>Waits until the user has unlocked the saved passwords, or would rather type.</summary>
    private async Task WaitUntilOpenAsync(CancellationToken cancellationToken)
    {
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var skipped = AskAboutSavedAsync(new SessionStatus.AwaitingUnlock(), stop.Token);
        var first = await Task.WhenAny(skipped, saved.WaitUntilOpenAsync(stop.Token));
        await first;
        _isSkipped = first == skipped;
        await stop.CancelAsync();
        session.Change(new SessionStatus.Connecting());
    }

    /// <returns>Whether to use it.</returns>
    private Task<bool> AskAboutSavedAsync(SessionStatus status, CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            _savedQuestion = (status as SessionStatus.AwaitingSavedPassword)?.Question;
        }

        return AskAsync(ref _useSaved, status, cancellationToken);
    }

    private async Task<Secret> AskUserPasswordAsync(bool again, SavedPasswordProblem? problem, CancellationToken cancellationToken)
    {
        var (text, save) = await AskAsync(ref _passwordAnswer, new SessionStatus.AwaitingPassword(again, problem, saved.ToUpdate, KeyToTell()), cancellationToken);
        var password = Secret.Of(text);
        _hasTyped = true;
        _knowsKeyResult = true;
        try
        {
            _toSave.Type(password, save);
            await _password.KeepAsync(password, cancellationToken);
        }
        catch
        {
            password.Dispose();
            throw;
        }

        session.Change(new SessionStatus.Connecting());
        return password;
    }

    /// <summary>The passphrase that opened the key before, or else the one that the user types now.</summary>
    private async Task<Secret> AskPassphraseAsync(bool again, CancellationToken cancellationToken)
    {
        if (again)
        {
            _passphrase.Forget();
            return await AskUserPassphraseAsync(again, cancellationToken);
        }

        return await _passphrase.TakeAsync(cancellationToken) ?? await AskUserPassphraseAsync(again, cancellationToken);
    }

    private async Task<Secret> AskUserPassphraseAsync(bool again, CancellationToken cancellationToken)
    {
        var text = await AskAsync(ref _passphraseAnswer, new SessionStatus.AwaitingPassphrase(again), cancellationToken);
        var passphrase = Secret.Of(text);
        try
        {
            await _passphrase.KeepAsync(passphrase, cancellationToken);
        }
        catch
        {
            passphrase.Dispose();
            throw;
        }

        session.Change(new SessionStatus.Connecting());
        return passphrase;
    }

    private void SetKeyResult(KeyResult result)
    {
        _keyResult = result;
        _knowsKeyResult = false;
    }

    /// <summary>Why the user is asked although the session has a key. Only until they answered, because then they know.</summary>
    private KeyResult? KeyToTell()
    {
        return !settings.UsesKey || _knowsKeyResult ? null : _keyResult ?? Sessions.KeyResult.NotWanted;
    }

    private async Task<IReadOnlyList<string>> AskQuestionsAsync(HostQuestions questions, CancellationToken cancellationToken)
    {
        SavedPasswordProblem? problem = null;
        var isFirst = !_hasAsked;
        _hasAsked = true;
        if (_isAnswering)
        {
            saved.GiveMore();
        }
        else
        {
            Pass();
        }

        _isAnswering = true;
        if (questions.AskForNewPassword)
        {
            // The one that the user typed first will not work again.
            _toSave.Forget();
        }

        _startsWithPassword |= isFirst && questions.AskForPassword;

        // Only the first question gets it, because a later one can be for something else. Once it was refused, this
        // only says so.
        if (questions.AskForPassword && (isFirst || saved.IsRefused))
        {
            var answer = await TakeSavedAsync(cancellationToken);
            using var password = answer.Password;
            if (password is not null)
            {
                return [Encoding.UTF8.GetString(password.Bytes.Span)];
            }

            problem = questions.Again && _hasTyped ? null : answer.Problem;
        }

        var canSave = questions.AskForPassword && (isFirst || (questions.Again && _startsWithPassword));
        lock (_lock)
        {
            _questionCount = questions.Questions.Count;
            _canSaveAnswer = canSave;
        }

        var (answers, save) = await AskAsync(ref _answers, new SessionStatus.AwaitingAnswers(questions, canSave, problem, canSave ? saved.ToUpdate : null, KeyToTell()), cancellationToken);
        _hasTyped = true;
        _knowsKeyResult = true;
        if (canSave)
        {
            using var password = Secret.Of(answers[0]);
            _toSave.Type(password, save);
        }

        session.Change(new SessionStatus.Connecting());
        return answers;
    }

    private Task<T> AskAsync<T>(ref TaskCompletionSource<T>? answer, SessionStatus question, CancellationToken cancellationToken)
    {
        // Ready before the question is asked, because the answer can come at once.
        var asked = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        lock (_lock)
        {
            answer = asked;
        }

        session.Ask(question);
        return asked.Task.WaitAsync(cancellationToken);
    }

    private void Answer<T>(ref TaskCompletionSource<T>? question, T answer)
    {
        TaskCompletionSource<T>? asked;
        lock (_lock)
        {
            asked = question;
            question = null;
        }

        (asked ?? throw new WrongStateException("The session did not ask for this.")).TrySetResult(answer);
    }

    /// <param name="Password">What goes to the host.</param>
    /// <param name="Save">Whether to save it once the host has accepted it.</param>
    private readonly record struct Typed(string Password, bool Save);

    /// <param name="Answers">What goes to the host.</param>
    /// <param name="Save">Whether to save the only one, which is a password, likewise.</param>
    private readonly record struct TypedAnswers(IReadOnlyList<string> Answers, bool Save);
}
