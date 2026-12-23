using System.Text;
using System.Threading.Channels;

namespace Thirl.Sessions.Tests;

/// <summary>What a session does by itself after its connection drops.</summary>
[Timeout(30_000)]
public sealed class ReconnectTests : IAsyncDisposable
{
    private static readonly HostKey _key = HostKey.FromBytes([0, 0, 0, 3, (byte)'o', (byte)'n', (byte)'e', 1]);
    private static readonly HostKey _otherKey = HostKey.FromBytes([0, 0, 0, 3, (byte)'o', (byte)'n', (byte)'e', 2]);

    private readonly TestTime _time = new();
    private readonly TestHost _host = new();
    private readonly SessionList _sessions;
    private readonly Channel<(Session Session, SessionStatus Status)> _changes = Channel.CreateUnbounded<(Session, SessionStatus)>();

    public ReconnectTests()
    {
        _sessions = new SessionList(_host, new TrustedHosts(new MemoryFile()), (session, status) => _changes.Writer.TryWrite((session, status)), _time);
    }

    public ValueTask DisposeAsync()
    {
        return _sessions.DisposeAsync();
    }

    [Test]
    [Arguments(EndReason.ConnectionLost)]
    [Arguments(EndReason.ClosedByHost)]
    public async Task ADrop_IsFollowedByANewShell_InTheSameSession(EndReason reason, CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken);
        shell.Print("old"u8);
        shell.End(reason);

        var waiting = await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        await Assert.That(waiting.Reason).IsEqualTo(reason);
        await Assert.That(waiting.Attempt).IsEqualTo(1);
        await Assert.That(waiting.Delay).IsBetween(TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(1.1));
        _time.Pass(TimeSpan.FromSeconds(2));
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var again = (await _host.NextAsync(cancellationToken)).Accept(_key);
        again.Print("new"u8);
        await NextAsync<SessionStatus.Connected>(cancellationToken);

        await Assert.That(await ReadAsync(session, cancellationToken)).IsEqualTo("old");
        await Assert.That(await ReadAsync(session, cancellationToken)).IsEqualTo("");
        await Assert.That(await ReadAsync(session, cancellationToken)).IsEqualTo("new");
    }

    [Test]
    [Arguments(EndReason.ShellEnded)]
    [Arguments(EndReason.ClosedByUser)]
    public async Task AnEndThatWasMeant_IsFinal(EndReason reason, CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);

        shell.End(reason);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(reason);
    }

    [Test]
    public async Task AFirstAttempt_ThatFails_IsFinal(CancellationToken cancellationToken)
    {
        _sessions.Open(Address(), new TerminalSize(80, 24));
        (await _host.NextAsync(cancellationToken)).Fail(EndReason.Refused);

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.Refused);
    }

    [Test]
    public async Task TheWaits_GrowTo30Seconds_AndEndAfter10Minutes(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);

        List<double> waits = [];
        EndReason[] failures = [EndReason.NameNotFound, EndReason.Refused, EndReason.NoAnswer, EndReason.Failed, EndReason.ConnectionLost, EndReason.ClosedByHost];
        while (await NextAsync(cancellationToken) is SessionStatus.WaitingToReconnect waiting)
        {
            waits.Add(waiting.Delay.TotalSeconds);
            await Assert.That(waiting.Attempt).IsEqualTo(waits.Count);
            _time.Pass(waiting.Delay);
            (await _host.NextAsync(cancellationToken)).Fail(failures[waits.Count % failures.Length]);
            await NextAsync<SessionStatus.Connecting>(cancellationToken);
        }

        double[] expected = [1, 2, 4, 8, 16, 30, 30, 30];
        foreach (var (wait, least) in waits.Zip(expected))
        {
            await Assert.That(wait).IsBetween(least, least * 1.1);
        }

        await Assert.That(waits.SkipLast(1).Skip(5)).All(wait => wait is >= 30 and <= 33);
        // One wait can end up to a second late, because the clock goes by the second.
        await Assert.That(waits.Sum()).IsBetween(575, 600);
        await Assert.That((_last as SessionStatus.Ended)?.Reason).IsEqualTo(EndReason.GaveUp);
    }

    [Test]
    [Arguments(EndReason.SignInFailed)]
    [Arguments(EndReason.NoSharedAlgorithm)]
    [Arguments(EndReason.NoSupportedSignIn)]
    public async Task AnAttempt_ThatCannotPassLater_StopsTheRetries(EndReason reason, CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);

        (await NextAttemptAsync(cancellationToken)).Fail(reason);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(reason);
    }

    [Test]
    public async Task AnotherKey_StopsTheRetries_AlsoAfterConnectOnce(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);

        await Assert.That((await NextAttemptAsync(cancellationToken)).Show(_otherKey)).IsFalse();

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.HostKeyChanged);
    }

    [Test]
    public async Task AKey_ThatWasRefusedWhileConnected_IsNotAcceptedAfterADrop(CancellationToken cancellationToken)
    {
        await ConnectAsync(cancellationToken, HostKeyDecision.Trust);
        _sessions.Open(Address(), new TerminalSize(80, 24));
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var first = await _host.NextAsync(cancellationToken);
        var shell = first.Accept(_key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);

        await Assert.That(first.Show(_otherKey)).IsFalse();
        shell.End(EndReason.ConnectionLost);

        await Assert.That((await NextAttemptAsync(cancellationToken)).Show(_otherKey)).IsFalse();
        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.HostKeyChanged);
    }

    [Test]
    public async Task ADrop_SoonAfterTheUserSignedIn_IsANewOne(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        var attempt = await NextAttemptAsync(cancellationToken);
        _ = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        _time.Pass(TimeSpan.FromMinutes(15));
        session.AnswerPassword("secret");
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        shell = attempt.Accept(_key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);

        shell.End(EndReason.ConnectionLost);

        await Assert.That((await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken)).Attempt).IsEqualTo(1);
    }

    [Test]
    public async Task ASession_ThatGetsItsTurnTooLate_GivesUp(CancellationToken cancellationToken)
    {
        List<TestShell> shells = [];
        for (var count = 0; count < 11; count++)
        {
            shells.Add((await ConnectAsync(cancellationToken)).Shell);
        }

        foreach (var shell in shells)
        {
            shell.End(EndReason.ConnectionLost);
            await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        }

        _time.Pass(TimeSpan.FromSeconds(2));
        List<TestHost.Attempt> attempts = [];
        for (var count = 0; count < 10; count++)
        {
            await NextAsync<SessionStatus.Connecting>(cancellationToken);
            attempts.Add(await _host.NextAsync(cancellationToken));
        }

        _time.Pass(TimeSpan.FromMinutes(11));
        attempts[0].Fail(EndReason.NoAnswer);

        // The one that failed, and the one that waited for its turn.
        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.GaveUp);
        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.GaveUp);
        await Assert.That(_host.Waiting).IsEqualTo(0);
    }

    [Test]
    public async Task AHost_ThatStopsWaitingForAnAnswer_IsNotTriedAgain(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        var attempt = await NextAttemptAsync(cancellationToken);
        _ = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);

        attempt.Fail(EndReason.ClosedByHost);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.ClosedByHost);
    }

    [Test]
    public async Task AfterAMinuteConnected_TheCountStartsAgain(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        shell = (await NextAttemptAsync(cancellationToken)).Accept(_key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        _time.Pass(TimeSpan.FromSeconds(50));

        shell.End(EndReason.ConnectionLost);
        var early = await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        await Assert.That(early.Attempt).IsEqualTo(2);
        _time.Pass(early.Delay);
        shell = (await _host.NextAsync(cancellationToken)).Accept(_key);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        _time.Pass(TimeSpan.FromSeconds(60));

        shell.End(EndReason.ConnectionLost);
        await Assert.That((await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken)).Attempt).IsEqualTo(1);
    }

    [Test]
    [Arguments(false)]
    [Arguments(true)]
    public async Task TimeAsleep_DoesNotCount_AndWakingTriesAtOnce(bool isCounted, CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        for (var attempt = 1; attempt <= 6; attempt++)
        {
            (await NextAttemptAsync(cancellationToken)).Fail(EndReason.NoAnswer);
        }

        await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        _time.Sleep(TimeSpan.FromHours(8), isCounted);

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        (await _host.NextAsync(cancellationToken)).Fail(EndReason.NoAnswer);
        // It would have given up if the hours counted.
        await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
    }

    [Test]
    public async Task ReconnectNow_DoesNotWait(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken);
        await Assert.That(session.ReconnectNow).Throws<WrongStateException>();
        shell.End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);

        session.ReconnectNow();

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        (await _host.NextAsync(cancellationToken)).Accept(_key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
    }

    [Test]
    [Arguments(false)]
    [Arguments(true)]
    public async Task StopRetrying_EndsTheSession_WithTheReasonOfTheDrop(bool duringAnAttempt, CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken);
        await Assert.That(session.StopRetrying).Throws<WrongStateException>();
        shell.End(EndReason.ClosedByHost);
        TestHost.Attempt? attempt = null;
        if (duringAnAttempt)
        {
            attempt = await NextAttemptAsync(cancellationToken);
        }
        else
        {
            await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        }

        session.StopRetrying();

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.ClosedByHost);
        // A host that asks just then gets nobody to answer.
        await Assert.That(async () => await (attempt?.AskPasswordAsync() ?? Task.FromCanceled<string>(new CancellationToken(true)))).Throws<OperationCanceledException>();
        await Assert.That(_changes.Reader.Count).IsEqualTo(0);
        await Assert.That(session.StopRetrying).Throws<WrongStateException>();
    }

    [Test]
    public async Task Close_WhileWaiting_EndsTheSession(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);

        await _sessions.CloseAsync(session.Id);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.ClosedByUser);
    }

    [Test]
    public async Task ManySessions_TryTenAtATime(CancellationToken cancellationToken)
    {
        List<TestShell> shells = [];
        for (var count = 0; count < 12; count++)
        {
            shells.Add((await ConnectAsync(cancellationToken)).Shell);
        }

        shells.ForEach(shell => shell.End(EndReason.ConnectionLost));
        for (var count = 0; count < 12; count++)
        {
            await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        }

        _time.Pass(TimeSpan.FromSeconds(2));
        List<TestHost.Attempt> attempts = [];
        for (var count = 0; count < 10; count++)
        {
            await NextAsync<SessionStatus.Connecting>(cancellationToken);
            attempts.Add(await _host.NextAsync(cancellationToken));
        }

        await Task.Delay(100, cancellationToken);
        await Assert.That(_host.Waiting).IsEqualTo(0);

        // One that succeeds, and one that has to ask the user, make room for the last two.
        attempts[0].Accept(_key);
        await _host.NextAsync(cancellationToken);
        _ = attempts[1].AskPasswordAsync();
        await _host.NextAsync(cancellationToken);
    }

    private SessionStatus? _last;

    private async Task<(Session Session, TestShell Shell)> ConnectAsync(CancellationToken cancellationToken, HostKeyDecision decision = HostKeyDecision.Once)
    {
        var session = _sessions.Open(Address(), new TerminalSize(80, 24));
        (await _host.NextAsync(cancellationToken)).Show(_key);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingHostKey>(cancellationToken);
        session.AnswerHostKey(decision);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var shell = (await _host.NextAsync(cancellationToken)).Accept(_key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        return (session, shell);
    }

    /// <summary>Waits as long as the session does, and gives its next attempt.</summary>
    private async Task<TestHost.Attempt> NextAttemptAsync(CancellationToken cancellationToken)
    {
        _time.Pass((await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken)).Delay);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        return await _host.NextAsync(cancellationToken);
    }

    private async Task<SessionStatus> NextAsync(CancellationToken cancellationToken)
    {
        return _last = (await _changes.Reader.ReadAsync(cancellationToken)).Status;
    }

    private async Task<T> NextAsync<T>(CancellationToken cancellationToken)
        where T : SessionStatus
    {
        var status = await NextAsync(cancellationToken);
        return status as T ?? throw new InvalidOperationException($"Expected {typeof(T).Name}, but the session is {status}.");
    }

    private static async Task<string> ReadAsync(Session session, CancellationToken cancellationToken)
    {
        return Encoding.UTF8.GetString((await session.ReadOutputAsync(cancellationToken)).Span);
    }

    private static HostAddress Address()
    {
        HostAddress.Parse("deploy@web-01", out var address);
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
