using System.Security.Cryptography;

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

    /// <summary>The shells whose output was not read to its end, the oldest first.</summary>
    private readonly Queue<IShell> _unread = [];

    private readonly Retries _retries;
    private readonly SessionPassword _password;

    /// <summary>The key that the host has to show when the session connects again.</summary>
    private HostKey? _accepted;

    /// <summary>When the last shell started, on the clock of the time awake. Null when the last attempt gave none.</summary>
    private TimeSpan? _connected;

    /// <summary>The user was asked something since the last attempt started.</summary>
    private volatile bool _hasAsked;

    /// <summary>It counts among the attempts that run at once.</summary>
    private bool _isTrying;
    private TaskCompletionSource? _reconnectNow;
    private Func<Task>? _stopRetrying;

    /// <summary>Set once the user stopped the retries. Completes when everything has heard of it.</summary>
    private Task? _stopping;
    private bool _hasEnded;

    internal Session(ITransport transport, TrustedHosts trustedHosts, Retries retries, PasswordKeeping passwords, HostAddress address, TerminalSize size, Action<Session, SessionStatus> onChange)
    {
        _transport = transport;
        _trustedHosts = trustedHosts;
        _address = address;
        _size = size;
        _onChange = onChange;
        _retries = retries;
        _password = new SessionPassword(passwords);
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
        var shell = _shell ?? throw new WrongStateException("The session has no shell.");
        return shell.WriteAsync(input, cancellationToken);
    }

    /// <summary>
    /// The next output. Empty at the end of a shell, also when the session goes on with another one. Its
    /// output comes after that.
    /// </summary>
    /// <exception cref="WrongStateException">There is no shell, or its end was already read.</exception>
    public async ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        IShell shell;
        lock (_lock)
        {
            shell = _unread.Count > 0 ? _unread.Peek() : throw new WrongStateException("The session has no shell.");
        }

        var output = await shell.ReadOutputAsync(cancellationToken);
        if (output.IsEmpty)
        {
            lock (_lock)
            {
                if (_unread.Count > 0 && _unread.Peek() == shell)
                {
                    _unread.Dequeue();
                }
            }
        }

        return output;
    }

    /// <summary>Forgets the password that would sign it in again. It then asks the user after a drop.</summary>
    public void ForgetPassword()
    {
        _password.Forget();
    }

    /// <summary>Connects again without waiting any longer.</summary>
    /// <exception cref="WrongStateException">The session does not wait to reconnect.</exception>
    public void ReconnectNow()
    {
        lock (_lock)
        {
            (_reconnectNow ?? throw new WrongStateException("The session does not wait to reconnect.")).TrySetResult();
        }
    }

    /// <summary>Ends a session that dropped, instead of connecting again.</summary>
    /// <exception cref="WrongStateException">The session is not reconnecting.</exception>
    public void StopRetrying()
    {
        lock (_lock)
        {
            // What it cancels runs elsewhere, and not under this lock.
            _stopping ??= (_stopRetrying ?? throw new WrongStateException("The session is not reconnecting."))();
        }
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
        _password.Dispose();
        _closing.Dispose();
    }

    private async Task LiveAsync()
    {
        SessionStatus.Ended end;
        try
        {
            end = await LiveToTheEndAsync();
        }
        finally
        {
            _password.Dispose();
        }

        Change(end);
    }

    private async Task<SessionStatus.Ended> LiveToTheEndAsync()
    {
        var end = await LiveOnceAsync(ConnectAsync, _closing.Token);
        var plan = new RetryPlan();
        while (_connected is { } connected && end.Reason is EndReason.ConnectionLost or EndReason.ClosedByHost)
        {
            if (_hasAsked)
            {
                // Somebody was there to answer, so this is a new drop and not more of the last one.
                plan = new RetryPlan();
            }

            plan.Drop(connected, _retries.Now);
            end = await ReconnectAsync(plan, end.Reason);
        }

        return end;
    }

    /// <summary>Connects, and stays connected until something ends that. Then <see cref="_connected"/> tells since when.</summary>
    private async Task<SessionStatus.Ended> LiveOnceAsync(Func<Task<IShell>> connect, CancellationToken cancellationToken)
    {
        _connected = null;
        try
        {
            await using var shell = await connect();
            lock (_lock)
            {
                // From here on, only closing ends the session.
                cancellationToken.ThrowIfCancellationRequested();
                _stopRetrying = null;
                _shell = shell;
                _unread.Enqueue(shell);
                shell.Resize(_size);
            }

            LetNextTry();
            _connected = _retries.Now;
            Change(new SessionStatus.Connected(shell.KeyExchange));
            try
            {
                return Ended(await shell.Ended.WaitAsync(_closing.Token));
            }
            finally
            {
                lock (_lock)
                {
                    _shell = null;
                }
            }
        }
        catch (OperationCanceledException) when (_closing.IsCancellationRequested)
        {
            return Ended(EndReason.ClosedByUser);
        }
        catch (HostKeyRefusedException)
        {
            return Ended(EndReason.HostKeyChanged);
        }
        catch (TrustedHostsException error)
        {
            // Our own words name the line. Those of the system can hold a path with the user's name.
            var cause = error.InnerException is FormatException ? error.InnerException.Message : error.InnerException?.GetType().Name;
            await Console.Error.WriteLineAsync($"Session {Id}: {error.Message} {cause}", CancellationToken.None);
            return Ended(EndReason.TrustedHostsUnavailable);
        }
        catch (TransportException error)
        {
            await Console.Error.WriteLineAsync($"Session {Id} failed: {error.InnerException?.GetType().Name ?? error.Message}", CancellationToken.None);
            return new SessionStatus.Ended(error.Reason, error.SignInMethods);
        }
    }

    /// <summary>
    /// Tries until the session is connected again, and returns how that ended. Otherwise returns why it
    /// stopped trying.
    /// </summary>
    private async Task<SessionStatus.Ended> ReconnectAsync(RetryPlan plan, EndReason dropped)
    {
        _connected = null;
        _password.AllowOffer();
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(_closing.Token);
        lock (_lock)
        {
            _stopRetrying = stop.CancelAsync;
        }

        try
        {
            while (plan.Next(_retries.Now, RandomNumberGenerator.GetInt32(1000) / 1000.0) is { } delay)
            {
                var isByUser = await WaitToReconnectAsync(new SessionStatus.WaitingToReconnect(dropped, plan.Attempt, delay), stop.Token);
                if (!isByUser && plan.IsOver(_retries.Now))
                {
                    break;
                }

                plan.Try();
                _hasAsked = false;
                Change(new SessionStatus.Connecting());
                var end = await LiveOnceAsync(() => ReopenAsync(stop.Token), stop.Token);
                LetNextTry();

                // Once the user was asked, a new attempt would only ask again, maybe while nobody is there.
                if (_connected is not null || _hasAsked || !CanPass(end.Reason))
                {
                    return end;
                }

                _password.ForgetIfOffered();
            }

            return Ended(EndReason.GaveUp);
        }
        catch (OperationCanceledException) when (stop.IsCancellationRequested)
        {
            return Ended(_closing.IsCancellationRequested ? EndReason.ClosedByUser : dropped);
        }
        finally
        {
            LetNextTry();
            Task? stopping;
            lock (_lock)
            {
                stopping = _stopping;
                _stopping = null;
                _stopRetrying = null;
            }

            await (stopping ?? Task.CompletedTask);
        }
    }

    /// <summary>Whether a later attempt can succeed where this one failed.</summary>
    private static bool CanPass(EndReason reason)
    {
        return reason is EndReason.NameNotFound or EndReason.Refused or EndReason.NoAnswer
            or EndReason.Failed or EndReason.ConnectionLost or EndReason.ClosedByHost;
    }

    /// <summary>Waits for the time of the next attempt and for its turn among all sessions, or for the user to ask for it now.</summary>
    /// <returns>Whether the user asked for it.</returns>
    private async Task<bool> WaitToReconnectAsync(SessionStatus.WaitingToReconnect waiting, CancellationToken cancellationToken)
    {
        using var waited = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var now = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var turn = AwaitTurnAsync(waiting.Delay, waited.Token);
        lock (_lock)
        {
            _reconnectNow = now;
        }

        Change(waiting);
        await Task.WhenAny(turn, now.Task);
        lock (_lock)
        {
            _reconnectNow = null;
        }

        if (now.Task.IsCompleted)
        {
            await waited.CancelAsync();
            await turn.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
            cancellationToken.ThrowIfCancellationRequested();
            return true;
        }

        await turn;
        return false;
    }

    private async Task AwaitTurnAsync(TimeSpan delay, CancellationToken cancellationToken)
    {
        await _retries.WaitForTurnAsync(delay, cancellationToken);
        Volatile.Write(ref _isTrying, true);
    }

    /// <summary>This session is no longer trying by itself, so another one can.</summary>
    private void LetNextTry()
    {
        if (Interlocked.Exchange(ref _isTrying, false))
        {
            _retries.EndTurn();
        }
    }

    /// <summary>Connects again to the host with the key that was accepted before, also when it is not a trusted one.</summary>
    private Task<IShell> ReopenAsync(CancellationToken cancellationToken)
    {
        var accepted = _accepted ?? throw new InvalidOperationException("The session was never connected.");
        return OpenAsync([accepted], key => key == accepted, cancellationToken);
    }

    private static SessionStatus.Ended Ended(EndReason reason)
    {
        return new SessionStatus.Ended(reason, []);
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
                if (!trusted.Contains(key))
                {
                    return false;
                }

                _accepted = key;
                return true;
            }, _closing.Token);
        }
        catch (HostKeyRefusedException) when (offered is not null)
        {
            // Below, because the user decides.
        }

        await DecideAsync(offered, trusted);
        Change(new SessionStatus.Connecting());
        _accepted = offered;
        return await OpenAsync([offered], key => key == offered, _closing.Token);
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

    private Task<IShell> OpenAsync(IReadOnlyList<HostKey> preferred, Func<HostKey, bool> acceptHostKey, CancellationToken cancellationToken)
    {
        List<string> types = [.. preferred.Select(key => key.Type)];
        return _transport.OpenAsync(new ConnectRequest(_address, _size, types, acceptHostKey, AskPasswordAsync, AskQuestionsAsync), cancellationToken);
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

        _hasAsked = true;
        LetNextTry();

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
        lock (_lock)
        {
            // An attempt that was given up can still ask something.
            if (_hasEnded)
            {
                return;
            }

            _hasEnded = status is SessionStatus.Ended;
            _onChange(this, status);
        }
    }
}
