using System.Text;

namespace Thirl.Sessions.Tests;

/// <summary>When a session with a key asks the user, what it tells, and when it forgets the passphrase.</summary>
[Timeout(30_000)]
public sealed class KeySessionTests : SessionScenario
{
    private const string Path = "/home/kim/.ssh/id_ed25519";
    private const string Passphrase = "open s\u00e9same";

    [Test]
    public async Task AfterADrop_ThePassphraseThatWorked_IsUsedWithoutAsking(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectWithKeyAsync(cancellationToken);

        for (var drop = 1; drop <= 2; drop++)
        {
            shell.End(EndReason.ConnectionLost);
            var attempt = await NextAttemptAsync(cancellationToken);
            await Assert.That(await GivenAsync(attempt)).IsEqualTo(Passphrase);
            shell = attempt.Accept(Key);
            // Nothing in between, so nobody was asked.
            await NextAsync<SessionStatus.Connected>(cancellationToken);
        }
    }

    [Test]
    public async Task AWrongPassphrase_IsForgotten_AndAskedForAgain(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);
        await TypePassphraseAsync(session, attempt, "wrong", cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(1);

        var asked = attempt.AskPassphraseAsync(again: true);

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassphrase>(cancellationToken)).Again).IsTrue();
        await Assert.That(Guard.Held).IsEqualTo(0);
        session.AnswerPassphrase(Passphrase);
        using var given = await asked;
        await Assert.That(Encoding.UTF8.GetString(given.Bytes.Span)).IsEqualTo(Passphrase);
    }

    [Test]
    public async Task APassphrase_ThatGotNoVerdict_IsNotUsedAgainForTheSameDrop(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectWithKeyAsync(cancellationToken);
        shell.End(EndReason.ConnectionLost);
        var attempt = await NextAttemptAsync(cancellationToken);
        await GivenAsync(attempt);
        attempt.Fail(EndReason.ConnectionLost);

        _ = (await NextAttemptAsync(cancellationToken)).AskPassphraseAsync();

        await NextAsync<SessionStatus.AwaitingPassphrase>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task SwitchingOff_ForgetsThePassphrase_AndKeepsNoNewOne(CancellationToken cancellationToken)
    {
        var (session, shell) = await ConnectWithKeyAsync(cancellationToken);

        Sessions.KeepPasswords(isOn: false);

        await Assert.That(Guard.Held).IsEqualTo(0);
        shell.End(EndReason.ConnectionLost);
        await TypePassphraseAsync(session, await NextAttemptAsync(cancellationToken), Passphrase, cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task TheEndOfTheSession_ForgetsThePassphrase(CancellationToken cancellationToken)
    {
        var (_, shell) = await ConnectWithKeyAsync(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(1);

        shell.End(EndReason.ShellEnded);

        await NextAsync<SessionStatus.Ended>(cancellationToken);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    [Arguments(KeyResult.Refused)]
    [Arguments(KeyResult.NeedsMore)]
    [Arguments(KeyResult.FileNotFound)]
    public async Task WhenTheKeyDoesNotDo_TheUserIsAskedAndToldWhy_UntilTheyAnswered(KeyResult result, CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);
        await Assert.That(((KeyFileRequest)attempt.Key).Path).IsEqualTo(Path);
        attempt.Key.Done(result);

        var asked = attempt.AskPasswordAsync();

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Key).IsEqualTo(result);
        session.AnswerPassword("wrong");
        (await asked).Dispose();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        _ = attempt.AskQuestionAsync("Code:");
        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Key).IsNull();
    }

    [Test]
    public async Task WhenTheHostWantsNoKey_TheUserIsToldThat(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);

        _ = attempt.AskQuestionAsync("Password:");

        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Key).IsEqualTo(KeyResult.NotWanted);
    }

    [Test]
    public async Task WhenNothingElseIsLeft_TheEndTellsAboutTheKey(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);
        attempt.Key.Done(KeyResult.Refused);

        attempt.Fail(EndReason.SignInFailed);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Key).IsEqualTo(KeyResult.Refused);
    }

    [Test]
    public async Task TheEnd_TellsAboutTheKey_OnlyWhenTheUserDoesNotKnowYet(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);
        attempt.Key.Done(KeyResult.Refused);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword("wrong");
        (await asked).Dispose();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        attempt.Fail(EndReason.SignInFailed);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Key).IsNull();
    }

    [Test]
    public async Task AKeyThatIsRefusedAfterThePassword_IsSaidAtTheEnd(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword("right");
        (await asked).Dispose();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        attempt.Key.Done(KeyResult.Refused);

        attempt.Fail(EndReason.SignInFailed);

        await Assert.That((await NextAsync<SessionStatus.Ended>(cancellationToken)).Key).IsEqualTo(KeyResult.Refused);
    }

    [Test]
    public async Task TheAgent_IsUsedAgainAfterADrop_WithTheSameKey(CancellationToken cancellationToken)
    {
        var choice = new AgentChoice("SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU");
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, agent: choice);
        await Assert.That(((AgentRequest)attempt.Key).Choice).IsEqualTo(choice);
        var shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);

        shell.End(EndReason.ConnectionLost);

        await Assert.That(((AgentRequest)(await NextAttemptAsync(cancellationToken)).Key).Choice).IsEqualTo(choice);
    }

    [Test]
    public async Task WhenTheAgentDoesNotDo_TheUserIsAskedAndToldWhy(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, agent: new AgentChoice());
        attempt.Key.Done(KeyResult.AgentNotRunning);

        _ = attempt.AskPasswordAsync();

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Key).IsEqualTo(KeyResult.AgentNotRunning);
    }

    private async Task<(Session Session, TestShell Shell)> ConnectWithKeyAsync(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, keyFile: Path);
        await TypePassphraseAsync(session, attempt, Passphrase, cancellationToken);
        var shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        return (session, shell);
    }

    private async Task TypePassphraseAsync(Session session, TestHost.Attempt attempt, string passphrase, CancellationToken cancellationToken)
    {
        var asked = attempt.AskPassphraseAsync();
        await NextAsync<SessionStatus.AwaitingPassphrase>(cancellationToken);
        session.AnswerPassphrase(passphrase);
        (await asked).Dispose();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
    }

    private static async Task<string> GivenAsync(TestHost.Attempt attempt)
    {
        using var given = await attempt.AskPassphraseAsync();
        return Encoding.UTF8.GetString(given.Bytes.Span);
    }
}
