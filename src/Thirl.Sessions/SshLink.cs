namespace Thirl.Sessions;

/// <summary>Connects a session over SSH. It checks the host's key, and signs the user in.</summary>
internal sealed class SshLink(Session session, ISshTransport transport, TrustedHosts trustedHosts, PasswordKeeping passwords, HostAddress address) : ILink
{
    private readonly Lock _lock = new();
    private readonly SessionPassword _password = new(passwords);
    private TaskCompletionSource<HostKeyDecision>? _hostKeyAnswer;
    private bool _hostKeyChanged;
    private TaskCompletionSource<string>? _passwordAnswer;
    private TaskCompletionSource<IReadOnlyList<string>>? _answers;
    private int _questionCount;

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

    public void AnswerPassword(string password)
    {
        Answer(ref _passwordAnswer, password);
    }

    /// <summary>The user's answers to the host's questions, in their order.</summary>
    public void AnswerQuestions(IReadOnlyList<string> answers)
    {
        lock (_lock)
        {
            if (answers.Count != _questionCount)
            {
                throw new WrongStateException("Each question needs one answer.");
            }

            Answer(ref _answers, answers);
        }
    }

    public void ForgetPassword()
    {
        _password.Forget();
    }

    /// <summary>Also a host that closed the connection, because the shell did not end.</summary>
    public bool IsDrop(EndReason reason)
    {
        return reason is EndReason.ConnectionLost or EndReason.ClosedByHost;
    }

    public void StartReconnecting()
    {
        _password.AllowOffer();
    }

    public void AttemptFailed()
    {
        _password.ForgetIfOffered();
    }

    public void Dispose()
    {
        _password.Dispose();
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

    private Task<IShell> OpenAsync(IReadOnlyList<HostKey> preferred, Func<HostKey, bool> acceptHostKey, CancellationToken cancellationToken)
    {
        List<string> types = [.. preferred.Select(key => key.Type)];
        return transport.OpenAsync(new ConnectRequest(address, session.Size, types, acceptHostKey, AskPasswordAsync, AskQuestionsAsync), cancellationToken);
    }

    /// <summary>The password that worked before, or else the one that the user types now.</summary>
    private async Task<Secret> AskPasswordAsync(bool again, CancellationToken cancellationToken)
    {
        if (again)
        {
            _password.Forget();
        }

        return (again ? null : await _password.TakeAsync(cancellationToken)) ?? await AskUserPasswordAsync(again, cancellationToken);
    }

    private async Task<Secret> AskUserPasswordAsync(bool again, CancellationToken cancellationToken)
    {
        var password = Secret.Of(await AskAsync(ref _passwordAnswer, new SessionStatus.AwaitingPassword(again), cancellationToken));
        try
        {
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

    private async Task<IReadOnlyList<string>> AskQuestionsAsync(HostQuestions questions, CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            _questionCount = questions.Questions.Count;
        }

        var answers = await AskAsync(ref _answers, new SessionStatus.AwaitingAnswers(questions), cancellationToken);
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
}
