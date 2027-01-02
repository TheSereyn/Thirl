using System.Threading.Channels;

namespace Thirl.Sessions.Tests;

/// <summary>A host that does what the test says, for each attempt to connect.</summary>
internal sealed class TestHost : ISshTransport
{
    private readonly Channel<Attempt> _attempts = Channel.CreateUnbounded<Attempt>();

    public Task<IShell> OpenAsync(ConnectRequest request, CancellationToken cancellationToken)
    {
        var attempt = new Attempt(request, cancellationToken);
        _attempts.Writer.TryWrite(attempt);
        return attempt.Result.WaitAsync(cancellationToken);
    }

    /// <summary>The next attempt, which now waits for what the host does.</summary>
    public async Task<Attempt> NextAsync(CancellationToken cancellationToken)
    {
        return await _attempts.Reader.ReadAsync(cancellationToken);
    }

    /// <summary>How many attempts the test did not look at yet.</summary>
    public int Waiting => _attempts.Reader.Count;

    internal sealed class Attempt(ConnectRequest request, CancellationToken cancellationToken)
    {
        private readonly TaskCompletionSource<IShell> _result = new(TaskCreationOptions.RunContinuationsAsynchronously);

        public Task<IShell> Result => _result.Task;

        public bool AllowsOlderAlgorithms => request.AllowsOlderAlgorithms;

        /// <summary>Shows a key that has to be accepted, and gives a shell without another word.</summary>
        public TestShell Accept(HostKey key)
        {
            if (!Show(key))
            {
                throw new InvalidOperationException("The key was refused.");
            }

            var shell = new TestShell();
            _result.TrySetResult(shell);
            return shell;
        }

        /// <summary>Shows a key, and hangs up when it is refused.</summary>
        public bool Show(HostKey key)
        {
            var isAccepted = request.AcceptHostKey(key);
            if (!isAccepted)
            {
                _result.TrySetException(new HostKeyRefusedException());
            }

            return isAccepted;
        }

        /// <summary>The host says no to what it got last.</summary>
        public void Refuse()
        {
            request.Refused();
        }

        public Task<IReadOnlyList<string>> AskQuestionAsync(string question, bool again = false)
        {
            return request.AskQuestionsAsync(HostQuestions.Create("", [new HostQuestion(question, IsVisible: false)], again), cancellationToken);
        }

        /// <summary>The key to sign in with. The host asks for that by calling this.</summary>
        public KeyRequest Key => request.Key ?? throw new InvalidOperationException("The session has no key.");

        public Task<Secret> AskPassphraseAsync(bool again = false)
        {
            return ((KeyFileRequest)Key).AskPassphraseAsync(again, cancellationToken);
        }

        public void Fail(EndReason reason)
        {
            _result.TrySetException(new TransportException { Reason = reason });
        }

        public Task<Secret> AskPasswordAsync(bool again = false)
        {
            return request.AskPasswordAsync(again, cancellationToken);
        }
    }
}

internal class TestShell : IShell
{
    private readonly Channel<string> _written = Channel.CreateUnbounded<string>();
    private readonly OutputBuffer _output = new();
    private readonly TaskCompletionSource<EndReason> _ended = new(TaskCreationOptions.RunContinuationsAsynchronously);

    public Protection Protection { get; } = new Protection.Encrypted(new KeyExchange("test", IsPostQuantum: true), []);

    public bool CanBreak => false;

    public Task<EndReason> Ended => _ended.Task;

    public void Print(ReadOnlySpan<byte> text)
    {
        _output.Write(text);
    }

    public void End(EndReason reason)
    {
        _output.Complete();
        _ended.TrySetResult(reason);
    }

    public ValueTask<ReadOnlyMemory<byte>> ReadOutputAsync(CancellationToken cancellationToken)
    {
        return _output.ReadAsync(cancellationToken);
    }

    /// <summary>What was sent and the test did not look at yet.</summary>
    public ChannelReader<string> Written => _written.Reader;

    /// <summary>When the device has taken what was typed. At once by default.</summary>
    public Task TakeTyping { get; set; } = Task.CompletedTask;

    public Task WriteAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        Write(input);
        return TakeTyping.WaitAsync(cancellationToken);
    }

    protected void Write(ReadOnlyMemory<byte> input)
    {
        _written.Writer.TryWrite(System.Text.Encoding.UTF8.GetString(input.Span));
    }

    public Task SendBreakAsync(CancellationToken cancellationToken)
    {
        return Task.CompletedTask;
    }

    public void Resize(TerminalSize size)
    {
    }

    public ValueTask DisposeAsync()
    {
        _output.Complete();
        return ValueTask.CompletedTask;
    }
}

/// <summary>A host for Telnet that does what the test says, for each attempt to connect.</summary>
internal sealed class TestTelnetHost : ITelnetTransport
{
    private readonly Channel<TaskCompletionSource<IShell>> _attempts = Channel.CreateUnbounded<TaskCompletionSource<IShell>>();

    public Task<IShell> OpenAsync(TelnetAddress address, TerminalSize size, CancellationToken cancellationToken)
    {
        var attempt = new TaskCompletionSource<IShell>(TaskCreationOptions.RunContinuationsAsynchronously);
        _attempts.Writer.TryWrite(attempt);
        return attempt.Task.WaitAsync(cancellationToken);
    }

    public async Task<TestShell> AcceptAsync(CancellationToken cancellationToken)
    {
        var shell = new TestShell();
        (await _attempts.Reader.ReadAsync(cancellationToken)).TrySetResult(shell);
        return shell;
    }

    public async Task FailAsync(EndReason reason, CancellationToken cancellationToken)
    {
        (await _attempts.Reader.ReadAsync(cancellationToken)).TrySetException(new TransportException { Reason = reason });
    }
}

/// <summary>Serial ports that do what the test says, for each time that one is opened.</summary>
internal sealed class TestSerialPorts : ISerialTransport
{
    private readonly Channel<TaskCompletionSource<ISerialShell>> _attempts = Channel.CreateUnbounded<TaskCompletionSource<ISerialShell>>();

    public Task<ISerialShell> OpenAsync(SerialAddress address, CancellationToken cancellationToken)
    {
        var attempt = new TaskCompletionSource<ISerialShell>(TaskCreationOptions.RunContinuationsAsynchronously);
        _attempts.Writer.TryWrite(attempt);
        return attempt.Task.WaitAsync(cancellationToken);
    }

    public async Task<TestSerialShell> AcceptAsync(CancellationToken cancellationToken, ControlLines? lines = null)
    {
        var shell = new TestSerialShell(lines);
        (await _attempts.Reader.ReadAsync(cancellationToken)).TrySetResult(shell);
        return shell;
    }

    public async Task FailAsync(TransportException error, CancellationToken cancellationToken)
    {
        (await _attempts.Reader.ReadAsync(cancellationToken)).TrySetException(error);
    }
}

internal sealed class TestSerialShell(ControlLines? lines) : TestShell, ISerialShell
{
    public ControlLines? ControlLines => lines;

    public List<(ControlLine Line, bool IsOn)> Switched { get; } = [];

    /// <summary>What the device does with a pasted line. At once by default.</summary>
    public Func<CancellationToken, Task> Take { get; set; } = _ => Task.CompletedTask;

    public async Task SendOutAsync(ReadOnlyMemory<byte> input, CancellationToken cancellationToken)
    {
        Write(input);
        await Take(cancellationToken);
    }

    public Task SetControlLineAsync(ControlLine line, bool isOn, CancellationToken cancellationToken)
    {
        Switched.Add((line, isOn));
        return Task.CompletedTask;
    }
}
