using System.Text;

namespace Thirl.Sessions.Tests;

/// <summary>When a session signs in again by itself, and when it forgets the password.</summary>
[Timeout(30_000)]
public sealed class KeptPasswordTests : SessionScenario
{
    private const string Password = "correct horse \u00e9";

    [Test]
    public async Task AfterADrop_ThePasswordThatWorked_IsOfferedWithoutAsking(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);

        for (var drop = 1; drop <= 2; drop++)
        {
            shell.End(EndReason.ConnectionLost);
            var attempt = await NextAttemptAsync(cancellationToken);
            await Assert.That(await OfferedAsync(attempt)).IsEqualTo(Password);
            shell = attempt.Accept(Key);
            // Nothing in between, so nobody was asked.
            await NextAsync<SessionStatus.Connected>(cancellationToken);
        }

        await Assert.That(Guard.Held).IsEqualTo(1);
    }

    [Test]
    public async Task ARefusedPassword_IsForgotten_AndNotOfferedAgain(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);
        var attempt = await NextAttemptAsync(cancellationToken);
        await OfferedAsync(attempt);

        var asked = attempt.AskPasswordAsync(again: true);
        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Again).IsTrue();
        await Assert.That(Guard.Held).IsEqualTo(0);

        // The new one takes its place.
        session.AnswerPassword("new");
        (await asked).Dispose();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        await Assert.That(await OfferedAsync(await NextAttemptAsync(cancellationToken))).IsEqualTo("new");
    }

    [Test]
    public async Task APassword_ThatGotNoVerdict_IsNotOfferedAgainForTheSameDrop(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);
        var attempt = await NextAttemptAsync(cancellationToken);
        await OfferedAsync(attempt);
        attempt.Fail(EndReason.ConnectionLost);

        _ = (await NextAttemptAsync(cancellationToken)).AskPasswordAsync();

        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task AWrongPassword_AtTheFirstSignIn_IsNotTheOneThatIsKept(CancellationToken cancellationToken)
    {
        var session = Sessions.Open(Address(), new TerminalSize(80, 24));
        (await Host.NextAsync(cancellationToken)).Show(Key);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingHostKey>(cancellationToken);
        session.AnswerHostKey(HostKeyDecision.Once);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var attempt = await Host.NextAsync(cancellationToken);
        await TypeAsync(session, attempt, "wrong", cancellationToken);
        await TypeAsync(session, attempt, Password, cancellationToken, again: true);
        var shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);

        shell.End(EndReason.ConnectionLost);

        await Assert.That(await OfferedAsync(await NextAttemptAsync(cancellationToken))).IsEqualTo(Password);
    }

    [Test]
    [Arguments(EndReason.ShellEnded)]
    [Arguments(EndReason.ClosedByUser)]
    public async Task TheEndOfTheSession_ForgetsThePassword(EndReason reason, CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);
        await Assert.That(Guard.Held).IsEqualTo(1);

        shell.End(reason);

        await NextAsync<SessionStatus.Ended>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    [Arguments(EndReason.SignInFailed)]
    [Arguments(EndReason.NoSharedAlgorithm)]
    public async Task AnAttempt_ThatStopsTheRetries_ForgetsThePassword(EndReason reason, CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);

        (await NextAttemptAsync(cancellationToken)).Fail(reason);

        await NextAsync<SessionStatus.Ended>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task AnotherKey_GetsNoPassword_AndForgetsIt(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);

        await Assert.That((await NextAttemptAsync(cancellationToken)).Show(OtherKey)).IsFalse();

        await NextAsync<SessionStatus.Ended>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task Close_ForgetsThePassword(CancellationToken cancellationToken)
    {
        var (session, _) = await ConnectAsync(cancellationToken, password: Password);

        await Sessions.CloseAsync(session.Id);

        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task APassword_ThatGotNoVerdict_IsForgottenAtOnce(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);
        var attempt = await NextAttemptAsync(cancellationToken);
        await OfferedAsync(attempt);

        attempt.Fail(EndReason.ConnectionLost);

        await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task SwitchingItOff_WhileAPasswordIsTyped_KeepsNothing(CancellationToken cancellationToken)
    {
        // The settings are read just before the user switches it off, so they still say yes.
        AfterReadingSettings = () => Sessions.KeepPasswords(false);

        await ConnectAsync(cancellationToken, password: Password);

        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task StopRetrying_ForgetsThePassword(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.WaitingToReconnect>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(1);

        session.StopRetrying();

        await NextAsync<SessionStatus.Ended>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task GivingUp_ForgetsThePassword(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectAsync(cancellationToken, password: Password);
        shell.End(EndReason.ConnectionLost);

        while (await NextAsync(cancellationToken) is SessionStatus.WaitingToReconnect waiting)
        {
            await Assert.That(Guard.Held).IsEqualTo(1);
            Time.Pass(waiting.Delay);
            (await Host.NextAsync(cancellationToken)).Fail(EndReason.NoAnswer);
            await NextAsync<SessionStatus.Connecting>(cancellationToken);
        }

        await Assert.That((Last as SessionStatus.Ended)?.Reason).IsEqualTo(EndReason.GaveUp);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task SwitchingItOff_ForgetsEveryPasswordAtOnce_AndTheUserIsAsked(CancellationToken cancellationToken)
    {
        await ConnectAsync(cancellationToken, password: "one");
        var (session, shell) = await ConnectAsync(cancellationToken, password: "two");
        await Assert.That(Guard.Held).IsEqualTo(2);

        Sessions.KeepPasswords(false);

        await Assert.That(Guard.Held).IsEqualTo(0);
        shell.End(EndReason.ConnectionLost);
        await TypeAsync(session, await NextAttemptAsync(cancellationToken), "two", cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task AStoredSetting_ThatIsOff_KeepsNothing(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;

        var (session, shell) = await ConnectAsync(cancellationToken, password: Password);

        await Assert.That(Guard.Held).IsEqualTo(0);
        shell.End(EndReason.ConnectionLost);
        await TypeAsync(session, await NextAttemptAsync(cancellationToken), Password, cancellationToken);
    }

    [Test]
    [Arguments(false, true)]
    [Arguments(true, false)]
    public async Task WithoutProtection_TheUserIsAsked(bool canProtect, bool canRead, CancellationToken cancellationToken)
    {
        Guard.CanProtect = canProtect;
        Guard.CanRead = canRead;

        var (session, shell) = await ConnectAsync(cancellationToken, password: Password);

        await Assert.That(Guard.Held).IsEqualTo(0);
        shell.End(EndReason.ConnectionLost);
        await TypeAsync(session, await NextAttemptAsync(cancellationToken), Password, cancellationToken);
    }

    [Test]
    public async Task AKey_ThatTheComputerDoesNotGiveBack_LeadsToAQuestion(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectAsync(cancellationToken, password: Password);
        Guard.CanRead = false;

        shell.End(EndReason.ConnectionLost);

        await TypeAsync(session, await NextAttemptAsync(cancellationToken), Password, cancellationToken);
    }

    [Test]
    public async Task AnswersToQuestions_AreNotKept(CancellationToken cancellationToken)
    {
        var session = Sessions.Open(Address(), new TerminalSize(80, 24));
        (await Host.NextAsync(cancellationToken)).Show(Key);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingHostKey>(cancellationToken);
        session.AnswerHostKey(HostKeyDecision.Once);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var attempt = await Host.NextAsync(cancellationToken);

        var asked = attempt.AskQuestionAsync("Password:");
        await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        session.AnswerQuestions([Password]);
        await asked;

        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task Secret_OnceDisposed_HoldsNothing(CancellationToken cancellationToken)
    {
        var secret = Secret.Of(Password);
        var bytes = secret.Bytes;
        await Assert.That(Encoding.UTF8.GetString(bytes.Span)).IsEqualTo(Password);

        secret.Dispose();

        await Assert.That(bytes.ToArray()).ContainsOnly(value => value == 0);
    }

    /// <summary>The host asks, and gets the password without a question to the user.</summary>
    private static async Task<string> OfferedAsync(TestHost.Attempt attempt)
    {
        using var password = await attempt.AskPasswordAsync();
        return Encoding.UTF8.GetString(password.Bytes.Span);
    }
}
