using System.Threading.Channels;

namespace Thirl.Sessions.Tests;

/// <summary>Sessions with a host and a clock that the test controls.</summary>
public abstract class SessionScenario : IAsyncDisposable
{
    private readonly Channel<(Session Session, SessionStatus Status)> _changes = Channel.CreateUnbounded<(Session, SessionStatus)>();

    protected SessionScenario()
    {
        Sessions = new SessionList(new Transports(Host, TelnetHost, SerialPorts), new TrustedHosts(new MemoryFile()), (session, status) => _changes.Writer.TryWrite((session, status)), (_, progress) => Progress.Add(progress), Time, new PasswordKeeping(Guard, _ => Task.FromResult(ReadSettings())), SavedPasswords);
    }

    protected static HostKey Key { get; } = HostKey.FromBytes([0, 0, 0, 3, (byte)'o', (byte)'n', (byte)'e', 1]);

    protected static HostKey OtherKey { get; } = HostKey.FromBytes([0, 0, 0, 3, (byte)'o', (byte)'n', (byte)'e', 2]);

    private protected TestTime Time { get; } = new();

    private protected TestHost Host { get; } = new();

    private protected TestTelnetHost TelnetHost { get; } = new();

    private protected TestSerialPorts SerialPorts { get; } = new();

    private protected TestGuard Guard { get; } = new();

    private protected TestSavedPasswords SavedPasswords { get; } = new();

    /// <summary>What the stored settings say.</summary>
    protected bool KeepsPasswords { get; set; } = true;

    protected Action? AfterReadingSettings { get; set; }

    protected SessionList Sessions { get; }

    /// <summary>All that was told about pastes.</summary>
    protected List<PasteProgress?> Progress { get; } = [];

    protected SessionStatus? Last { get; private set; }

    /// <summary>How many changes the test did not look at yet.</summary>
    protected int Unseen => _changes.Reader.Count;

    public async ValueTask DisposeAsync()
    {
        await Sessions.DisposeAsync();
        GC.SuppressFinalize(this);
    }

    /// <summary>Connects a session. With a password, the host asks for that.</summary>
    private protected async Task<(Session Session, TestShell Shell)> ConnectAsync(CancellationToken cancellationToken, HostKeyDecision decision = HostKeyDecision.Once, string? password = null)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, decision);
        if (password is not null)
        {
            await TypeAsync(session, attempt, password, cancellationToken);
        }

        var shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        return (session, shell);
    }

    /// <summary>Connects a session until the host can ask who signs in.</summary>
    private protected async Task<(Session Session, TestHost.Attempt Attempt)> ConnectToSignInAsync(CancellationToken cancellationToken, HostKeyDecision decision = HostKeyDecision.Once, string? savedPasswordId = null, string address = "deploy@web-01", bool allowsOlderAlgorithms = false, string? keyFile = null, AgentChoice? agent = null)
    {
        var session = Sessions.Open(Address(address), new TerminalSize(80, 24), new SshSettings(savedPasswordId, keyFile, agent, allowsOlderAlgorithms));
        (await Host.NextAsync(cancellationToken)).Show(Key);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingHostKey>(cancellationToken);
        session.AnswerHostKey(decision);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        return (session, await Host.NextAsync(cancellationToken));
    }

    /// <summary>The host asks, and the user types a password. Checks that the host gets it.</summary>
    private protected async Task TypeAsync(Session session, TestHost.Attempt attempt, string password, CancellationToken cancellationToken, bool again = false)
    {
        var asked = attempt.AskPasswordAsync(again);
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword(password);
        using var sent = await asked;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That(System.Text.Encoding.UTF8.GetString(sent.Bytes.Span)).IsEqualTo(password);
    }

    /// <summary>Waits as long as the session does, and gives its next attempt.</summary>
    private protected async Task<TestHost.Attempt> NextAttemptAsync(CancellationToken cancellationToken)
    {
        Time.Pass((await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken)).Delay);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        return await Host.NextAsync(cancellationToken);
    }

    protected async Task<SessionStatus> NextAsync(CancellationToken cancellationToken)
    {
        Last = (await _changes.Reader.ReadAsync(cancellationToken)).Status;
        return Last;
    }

    protected async Task<T> NextAsync<T>(CancellationToken cancellationToken)
        where T : SessionStatus
    {
        var status = await NextAsync(cancellationToken);
        return status as T ?? throw new InvalidOperationException($"Expected {typeof(T).Name}, but the session is {status}.");
    }

    private bool ReadSettings()
    {
        var isWanted = KeepsPasswords;
        AfterReadingSettings?.Invoke();
        return isWanted;
    }

    protected static HostAddress Address(string text = "deploy@web-01")
    {
        HostAddress.Parse(text, out var address);
        return address ?? throw new InvalidOperationException("The address is not valid.");
    }

    private sealed class MemoryFile : ITrustedHostsFile
    {
        private string _text = "";

        public Task<string> ReadAsync(CancellationToken cancellationToken)
        {
            return Task.FromResult(_text);
        }

        public Task ChangeAsync(Func<string, string?> change, CancellationToken cancellationToken)
        {
            _text = change(_text) ?? _text;
            return Task.CompletedTask;
        }
    }
}
