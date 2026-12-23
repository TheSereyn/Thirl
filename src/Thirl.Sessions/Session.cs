namespace Thirl.Sessions;

/// <summary>One live link to a host, from the first attempt to connect until it ends.</summary>
public sealed class Session : IAsyncDisposable
{
    private readonly ITransport _transport;
    private readonly TrustedHosts _trustedHosts;
    private readonly HostAddress _address;
    private readonly Action<Session, SessionStatus> _onChange;
    private readonly CancellationTokenSource _closing = new();
    private readonly Lock _lock = new();
    private readonly Task _life;
    private TaskCompletionSource<HostKeyDecision>? _hostKeyAnswer;
    private bool _hostKeyChanged;
    private TaskCompletionSource<string>? _passwordAnswer;
    private TaskCompletionSource<IReadOnlyList<string>>? _answers;
    private int _questionCount;
    private TerminalSize _size;
    private IShell? _shell;

    internal Session(ITransport transport, TrustedHosts trustedHosts, HostAddress address, TerminalSize size, Action<Session, SessionStatus> onChange)
    {
        _transport = transport;
        _trustedHosts = trustedHosts;
        _address = address;
        _size = size;
        _onChange = onChange;
        _life = Task.Run(LiveAsync);
    }

    public string Id { get; } = Guid.NewGuid().ToString("N");

    /// <summary>The user's decision on the host's key.</summary>
    /// <exception cref="WrongStateException">
    /// The session did not ask for this. A changed key can only be replaced, and never trusted as if the
    /// host were new, so that no caller can miss the warning.
    /// </exception>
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
    /// <exception cref="WrongStateException">The host asked nothing, or asked another number of questions.</exception>
    public void AnswerQuestions(IReadOnlyList<string> answers)
    {
        ArgumentNullException.ThrowIfNull(answers);
        lock (_lock)
        {
            if (answers.Count != _questionCount)
            {
                throw new WrongStateException("Each question needs one answer.");
            }

            Answer(ref _answers, answers);
        }
    }

    public Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        return Shell.WriteAsync(input, cancellationToken);
    }

    public ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        return Shell.ReadOutputAsync(cancellationToken);
    }

    /// <summary>Tells the host the size of the terminal, now or as soon as there is a shell.</summary>
    public void Resize(TerminalSize size)
    {
        lock (_lock)
        {
            _size = size;
            _shell?.Resize(size);
        }
    }

    /// <summary>Ends the session, whatever it is doing.</summary>
    public async ValueTask DisposeAsync()
    {
        await _closing.CancelAsync();
        await _life;
        _closing.Dispose();
    }

    private IShell Shell => _shell ?? throw new WrongStateException("The session has no shell.");

    private async Task LiveAsync()
    {
        var reason = EndReason.ClosedByUser;
        IReadOnlyList<string> signInMethods = [];
        try
        {
            await using var shell = await ConnectAsync();
            lock (_lock)
            {
                _shell = shell;
                shell.Resize(_size);
            }

            Change(new SessionStatus.Connected(shell.KeyExchange));
            reason = await shell.Ended.WaitAsync(_closing.Token);
        }
        catch (OperationCanceledException) when (_closing.IsCancellationRequested)
        {
            // The user closed the session.
        }
        catch (HostKeyRefusedException)
        {
            reason = EndReason.HostKeyChanged;
        }
        catch (TrustedHostsException error)
        {
            // Our own words name the line. Those of the system can hold a path with the user's name.
            var cause = error.InnerException is FormatException ? error.InnerException.Message : error.InnerException?.GetType().Name;
            await Console.Error.WriteLineAsync($"Session {Id}: {error.Message} {cause}");
            reason = EndReason.TrustedHostsUnavailable;
        }
        catch (TransportException error)
        {
            await Console.Error.WriteLineAsync($"Session {Id} failed: {error.InnerException?.GetType().Name ?? error.Message}");
            reason = error.Reason;
            signInMethods = error.SignInMethods;
        }

        Change(new SessionStatus.Ended(reason, signInMethods));
    }

    /// <summary>
    /// Connects once to a trusted host. Otherwise it connects twice. The first attempt only learns the key,
    /// so that no connection is held open while the user thinks. The second accepts exactly that key.
    /// </summary>
    private async Task<IShell> ConnectAsync()
    {
        Change(new SessionStatus.Connecting());
        var trusted = await _trustedHosts.KeysOfAsync(_address, _closing.Token);
        HostKey? offered = null;
        try
        {
            return await OpenAsync(trusted, key =>
            {
                offered = key;
                return trusted.Contains(key);
            });
        }
        catch (HostKeyRefusedException) when (offered is not null)
        {
            // Below, because the user decides.
        }

        await DecideAsync(offered, trusted);
        Change(new SessionStatus.Connecting());
        return await OpenAsync([offered], key => key == offered);
    }

    /// <summary>Asks the user about a key that is not trusted. Returns only when Thirl may connect to it.</summary>
    private async Task DecideAsync(HostKey offered, IReadOnlyList<HostKey> trusted)
    {
        while (true)
        {
            var decision = await AskAboutKeyAsync(offered, trusted);
            if (decision is HostKeyDecision.Trust or HostKeyDecision.Replace)
            {
                await _trustedHosts.TrustAsync(_address, offered, shown: trusted, _closing.Token);
            }

            // Another window can have trusted a key while the user was thinking. Then the answer was to a
            // question that no longer holds, so ask about what is trusted now.
            var now = await _trustedHosts.KeysOfAsync(_address, _closing.Token);
            if (now.Contains(offered) || (decision == HostKeyDecision.Once && now.SequenceEqual(trusted)))
            {
                return;
            }

            trusted = now;
        }
    }

    private async Task<HostKeyDecision> AskAboutKeyAsync(HostKey offered, IReadOnlyList<HostKey> trusted)
    {
        var changed = trusted.Count > 0;
        lock (_lock)
        {
            _hostKeyChanged = changed;
        }

        SessionStatus question = changed ? new SessionStatus.HostKeyChanged(offered, trusted) : new SessionStatus.AwaitingHostKey(offered);
        var decision = await AskAsync(ref _hostKeyAnswer, question, _closing.Token);
        if (decision == HostKeyDecision.Cancel)
        {
            if (changed)
            {
                throw new HostKeyRefusedException("The user kept the host blocked.");
            }

            await _closing.CancelAsync();
            _closing.Token.ThrowIfCancellationRequested();
        }

        return decision;
    }

    private Task<IShell> OpenAsync(IReadOnlyList<HostKey> preferred, Func<HostKey, bool> acceptHostKey)
    {
        List<string> types = [.. preferred.Select(key => key.Type)];
        return _transport.OpenAsync(new ConnectRequest(_address, _size, types, acceptHostKey, AskPasswordAsync, AskQuestionsAsync), _closing.Token);
    }

    private async Task<string> AskPasswordAsync(bool again, CancellationToken cancellationToken)
    {
        var password = await AskAsync(ref _passwordAnswer, new SessionStatus.AwaitingPassword(again), cancellationToken);
        Change(new SessionStatus.Connecting());
        return password;
    }

    private async Task<IReadOnlyList<string>> AskQuestionsAsync(HostQuestions questions, CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            _questionCount = questions.Questions.Count;
        }

        var answers = await AskAsync(ref _answers, new SessionStatus.AwaitingAnswers(questions), cancellationToken);
        Change(new SessionStatus.Connecting());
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

        Change(question);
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

    private void Change(SessionStatus status)
    {
        _onChange(this, status);
    }
}
