namespace Thirl.Sessions.Tests;

/// <summary>What a Telnet session does after a drop, by the same rules as SSH with one exception.</summary>
public sealed class TelnetReconnectTests : SessionScenario
{
    [Test]
    public async Task LostConnection_IsTriedAgain_UntilTheHostIsBack(CancellationToken cancellationToken)
    {
        await using var shell = await ConnectAsync(cancellationToken);

        shell.End(EndReason.ConnectionLost);
        Time.Pass((await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken)).Delay);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await TelnetHost.FailAsync(EndReason.Refused, cancellationToken);
        var second = await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        await Assert.That(second.Attempt).IsEqualTo(2);
        Time.Pass(second.Delay);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await using var again = await TelnetHost.AcceptAsync(cancellationToken);

        await NextAsync<SessionStatus.Connected>(cancellationToken);
    }

    [Test]
    [Arguments(EndReason.ClosedByHost)]
    [Arguments(EndReason.ShellEnded)]
    public async Task NormalEnd_IsNotTriedAgain(EndReason reason, CancellationToken cancellationToken)
    {
        await using var shell = await ConnectAsync(cancellationToken);

        shell.End(reason);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(reason);
    }

    [Test]
    public async Task FirstAttempt_ThatFails_IsNotTriedAgain(CancellationToken cancellationToken)
    {
        Open();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        await TelnetHost.FailAsync(EndReason.NoAnswer, cancellationToken);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Reason).IsEqualTo(EndReason.NoAnswer);
    }

    private async Task<TestShell> ConnectAsync(CancellationToken cancellationToken)
    {
        Open();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var shell = await TelnetHost.AcceptAsync(cancellationToken);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        return shell;
    }

    private void Open()
    {
        TelnetAddress.Parse("console-01", out var address);
        Sessions.Open(address ?? throw new InvalidOperationException("The address is not valid."), new TerminalSize(80, 24));
    }
}
