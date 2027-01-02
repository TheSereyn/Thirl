using System.Security.Cryptography;

namespace Thirl.Sessions;

/// <summary>One live link to a host or a serial port, from the first attempt to connect until it ends.</summary>
public sealed class Session : IAsyncDisposable
{
    private readonly ILink _link;
    private readonly Action<Session, SessionStatus> _onChange;
    private readonly CancellationTokenSource _closing = new();
    private readonly Lock _lock = new();
    private readonly Task _life;
    private TerminalSize _size;
    private IShell? _shell;

    /// <summary>The shells whose output was not read to its end, the oldest first.</summary>
    private readonly Queue<IShell> _unread = [];

    private readonly Retries _retries;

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

    /// <param name="link">Makes what connects this session to its host.</param>
    /// <param name="retries">What all sessions share to connect again.</param>
    /// <param name="size">The size of the terminal.</param>
    /// <param name="onChange">Gets every change, in order.</param>
    internal Session(Func<Session, ILink> link, Retries retries, TerminalSize size, Action<Session, SessionStatus> onChange)
    {
        _size = size;
        _onChange = onChange;
        _retries = retries;
        _link = link(this);
        _life = Task.Run(LiveAsync);
    }

    public string Id { get; } = Guid.NewGuid().ToString("N");

    /// <summary>The size of the terminal now.</summary>
    internal TerminalSize Size
    {
        get
        {
            lock (_lock)
            {
                return _size;
            }
        }
    }

    private PacedShell Serial => _shell as PacedShell ?? throw new WrongStateException("The session has no open serial port.");

    private SshLink Ssh => _link as SshLink ?? throw new WrongStateException("Only an SSH session asks for this.");

    /// <summary>The user's decision on the host's key.</summary>
    /// <exception cref="WrongStateException">
    /// The session did not ask for this. A changed key can only be replaced, and never trusted as if the
    /// host were new, so that no caller can miss the warning.
    /// </exception>
    public void AnswerHostKey(HostKeyDecision decision)
    {
        Ssh.AnswerHostKey(decision);
    }

    /// <summary>The host and the user of an SSH session.</summary>
    /// <exception cref="WrongStateException">It is not one.</exception>
    public HostAddress Address => Ssh.Address;

    /// <param name="password">The password of the host.</param>
    /// <param name="save">The user wants to save it. <see cref="SessionStatus.Connected"/> tells when that is possible.</param>
    /// <exception cref="WrongStateException">The session did not ask for this.</exception>
    public void AnswerPassword(string password, bool save = false)
    {
        Ssh.AnswerPassword(password, save);
    }

    /// <param name="passphrase">What opens the session's key file.</param>
    /// <exception cref="WrongStateException">The session did not ask for this.</exception>
    public void AnswerPassphrase(string passphrase)
    {
        Ssh.AnswerPassphrase(passphrase);
    }

    /// <summary>The password that the user typed and wants to save. It stays here until <see cref="AdoptSavedPassword"/> or <see cref="ForgetPasswordToSave"/>.</summary>
    /// <returns>For the caller to dispose. Null when this computer cannot protect it in memory.</returns>
    /// <exception cref="WrongStateException">There is none, or the host did not accept it yet.</exception>
    public Secret? ReadPasswordToSave()
    {
        return Ssh.ReadPasswordToSave();
    }

    /// <summary>The saved password that the host refused in this session, which the user can update.</summary>
    /// <exception cref="WrongStateException">It is not an SSH session.</exception>
    public SavedPasswordVersion? RefusedPassword => Ssh.RefusedPassword;

    /// <summary>The password that the user typed is saved. The session signs in with that from now on.</summary>
    /// <param name="id">The saved password that it is in.</param>
    /// <exception cref="WrongStateException">It is not an SSH session.</exception>
    public void AdoptSavedPassword(string id)
    {
        ArgumentNullException.ThrowIfNull(id);
        Ssh.AdoptSavedPassword(id);
    }

    /// <summary>The user does not want to save the password that they typed.</summary>
    /// <exception cref="WrongStateException">It is not an SSH session.</exception>
    public void ForgetPasswordToSave()
    {
        Ssh.ForgetPasswordToSave();
    }

    /// <summary>The user types the password of the host, instead of unlocking or using the saved one.</summary>
    /// <exception cref="WrongStateException">The session does not wait for that.</exception>
    public void SkipSavedPassword()
    {
        Ssh.SkipSavedPassword();
    }

    /// <summary>The user wants the saved password sent to this host, now and later.</summary>
    /// <param name="isHostConfirmed">Whether the user agreed to the host outside the page. Needed when <see cref="SavedPasswordQuestion.IsOtherHost"/> is set.</param>
    /// <exception cref="WrongStateException">The session did not ask for this, or the host is not confirmed.</exception>
    public void UseSavedPassword(bool isHostConfirmed)
    {
        Ssh.UseSavedPassword(isHostConfirmed);
    }

    /// <summary>The user's answers to the host's questions, in their order.</summary>
    /// <param name="answers">One for each question.</param>
    /// <param name="save">The only answer is a password, and the user wants to save it.</param>
    /// <exception cref="WrongStateException">The host asked nothing, or asked another number of questions, or not for a password.</exception>
    public void AnswerQuestions(IReadOnlyList<string> answers, bool save = false)
    {
        ArgumentNullException.ThrowIfNull(answers);
        Ssh.AnswerQuestions(answers, save);
    }

    public Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        var shell = _shell ?? throw new WrongStateException("The session has no shell.");
        return shell.WriteAsync(input, cancellationToken);
    }

    /// <summary>
    /// Sends pasted text to a serial port, line by line. What the user types meanwhile is sent after it. Completes
    /// when it was sent or stopped.
    /// </summary>
    /// <exception cref="WrongStateException">The session has no open serial port, or it has gone.</exception>
    public Task PasteAsync(ReadOnlyMemory<byte> text)
    {
        return Serial.PasteAsync(text);
    }

    /// <summary>Sends nothing more of what was pasted.</summary>
    /// <exception cref="WrongStateException">The session has no open serial port.</exception>
    public Task StopPasteAsync()
    {
        return Serial.StopPasteAsync();
    }

    /// <summary>Changes the wait after each pasted line, also for a paste that is under way.</summary>
    /// <exception cref="ArgumentOutOfRangeException">The wait is not from 0 to 1 second.</exception>
    /// <exception cref="WrongStateException">The session has no open serial port.</exception>
    public void SetPasteWait(TimeSpan wait)
    {
        LineSettings.CheckPasteWait(wait);
        Serial.SetPasteWait(wait);
    }

    /// <summary>Sends a break, which interrupts a device that otherwise takes no input.</summary>
    /// <exception cref="WrongStateException">There is no shell, or it cannot send a break.</exception>
    public Task SendBreakAsync(CancellationToken cancellationToken)
    {
        return _shell is { CanBreak: true } shell
            ? shell.SendBreakAsync(cancellationToken)
            : throw new WrongStateException("The session cannot send a break.");
    }

    /// <summary>Switches a control line of a serial port.</summary>
    /// <exception cref="WrongStateException">There is no such line, or flow control uses it.</exception>
    public Task SetControlLineAsync(ControlLine line, bool isOn, CancellationToken cancellationToken)
    {
        return _shell is PacedShell { ControlLines: { } lines } shell && (line == ControlLine.Dtr || lines.Rts is not null)
            ? shell.SetControlLineAsync(line, isOn, cancellationToken)
            : throw new WrongStateException("The session has no such line to switch.");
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

    /// <summary>Forgets the password, and the passphrase of a key, that would sign it in again. It then asks the user after a drop.</summary>
    public void ForgetPassword()
    {
        (_link as SshLink)?.ForgetPassword();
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
        _link.Dispose();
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
            _link.Dispose();
        }

        Change(end);
    }

    private async Task<SessionStatus.Ended> LiveToTheEndAsync()
    {
        var end = await LiveOnceAsync(() => _link.ConnectAsync(_closing.Token), _closing.Token);
        var plan = new RetryPlan();
        while (_connected is { } connected && _link.IsDrop(end.Reason))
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
            Change(new SessionStatus.Connected(shell.Protection, shell.CanBreak, (shell as PacedShell)?.ControlLines, _link is SshLink { CanSavePassword: true }));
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
            return new SessionStatus.Ended(error.Reason, error.SignInMethods, error.PortGroup, error.OlderAlgorithms, (_link as SshLink)?.KeyResult);
        }
    }

    /// <summary>
    /// Tries until the session is connected again, and returns how that ended. Otherwise returns why it
    /// stopped trying.
    /// </summary>
    private async Task<SessionStatus.Ended> ReconnectAsync(RetryPlan plan, EndReason dropped)
    {
        _connected = null;
        _link.StartReconnecting();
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
                var end = await LiveOnceAsync(() => _link.ReconnectAsync(stop.Token), stop.Token);
                LetNextTry();

                // Once the user was asked, a new attempt would only ask again, maybe while nobody is there.
                if (_connected is not null || _hasAsked || !CanPass(end.Reason))
                {
                    return end;
                }

                _link.AttemptFailed();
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

    private static SessionStatus.Ended Ended(EndReason reason)
    {
        return new SessionStatus.Ended(reason, []);
    }

    /// <summary>Asks the user something. An attempt that waits for a person takes no turn from other sessions.</summary>
    internal void Ask(SessionStatus question)
    {
        _hasAsked = true;
        LetNextTry();
        Change(question);
    }

    /// <summary>The user does not want to go on.</summary>
    internal Task CancelAsync()
    {
        return _closing.CancelAsync();
    }

    internal void Change(SessionStatus status)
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
