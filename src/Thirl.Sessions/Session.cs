namespace Thirl.Sessions;

/// <summary>One live link to a host, from the first attempt to connect until it ends.</summary>
public sealed class Session : IAsyncDisposable
{
    private readonly ITransport _transport;
    private readonly HostAddress _address;
    private readonly Action<Session, SessionStatus> _onChange;
    private readonly CancellationTokenSource _closing = new();
    private readonly Lock _lock = new();
    private readonly Task _life;
    private TaskCompletionSource<bool>? _hostKeyAnswer;
    private TaskCompletionSource<string>? _passwordAnswer;
    private TerminalSize _size;
    private IShell? _shell;

    internal Session(ITransport transport, HostAddress address, TerminalSize size, Action<Session, SessionStatus> onChange)
    {
        _transport = transport;
        _address = address;
        _size = size;
        _onChange = onChange;
        _life = Task.Run(LiveAsync);
    }

    public string Id { get; } = Guid.NewGuid().ToString("N");

    /// <summary>The user's decision on the host's key.</summary>
    public void AnswerHostKey(bool accept)
    {
        Answer(ref _hostKeyAnswer, accept);
    }

    public void AnswerPassword(string password)
    {
        Answer(ref _passwordAnswer, password);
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
        catch (TransportException error)
        {
            await Console.Error.WriteLineAsync($"Session {Id} failed: {error.InnerException?.GetType().Name ?? error.Message}");
            reason = EndReason.Failed;
        }

        Change(new SessionStatus.Ended(reason));
    }

    /// <summary>
    /// Connects twice when the key is not known yet. The first attempt only learns the key, so that no
    /// connection is held open while the user thinks. The second accepts exactly that key.
    /// </summary>
    private async Task<IShell> ConnectAsync()
    {
        HostKey? offered = null;
        try
        {
            return await OpenAsync(key =>
            {
                offered = key;
                return false;
            });
        }
        catch (HostKeyRefusedException) when (offered is not null)
        {
            var accepted = offered;
            if (!await AskAsync(ref _hostKeyAnswer, new SessionStatus.AwaitingHostKey(accepted), _closing.Token))
            {
                await _closing.CancelAsync();
            }

            return await OpenAsync(key => key == accepted);
        }
    }

    private Task<IShell> OpenAsync(Func<HostKey, bool> acceptHostKey)
    {
        _closing.Token.ThrowIfCancellationRequested();
        Change(new SessionStatus.Connecting());
        return _transport.OpenAsync(new ConnectRequest(_address, _size, acceptHostKey, AskPasswordAsync), _closing.Token);
    }

    private async Task<string> AskPasswordAsync(CancellationToken cancellationToken)
    {
        var password = await AskAsync(ref _passwordAnswer, new SessionStatus.AwaitingPassword(), cancellationToken);
        Change(new SessionStatus.Connecting());
        return password;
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
