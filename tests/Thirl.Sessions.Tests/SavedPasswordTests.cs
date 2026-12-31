using System.Text;

namespace Thirl.Sessions.Tests;

/// <summary>When a session signs in with a saved password, and when it asks the user.</summary>
[Timeout(30_000)]
public sealed class SavedPasswordTests : SessionScenario
{
    private const string Id = "one";
    private const string Password = "saved \u00e9";

    public SavedPasswordTests()
    {
        SavedPasswords.Add(Id, Password, Address().Place);
        SavedPasswords.Unlock();
    }

    [Test]
    public async Task SignIn_UsesIt_AlsoAfterEachDrop(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        for (var time = 1; time <= 3; time++)
        {
            await Assert.That(await TextOfAsync(attempt.AskPasswordAsync())).IsEqualTo(Password);
            var shell = attempt.Accept(Key);
            // Nothing in between, so nobody was asked.
            await NextAsync<SessionStatus.Connected>(cancellationToken);
            shell.End(EndReason.ConnectionLost);
            attempt = await NextAttemptAsync(cancellationToken);
        }

        // It is not one of the passwords that stay in memory.
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task Refused_AsksTheUser_AndIsNeverTriedAgain(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(attempt.AskPasswordAsync());

        attempt.Refuse();
        var asked = attempt.AskPasswordAsync(again: true);

        await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: true, SavedPasswordProblem.Refused));
        session.AnswerPassword("typed");
        await Assert.That(await TextOfAsync(asked)).IsEqualTo("typed");
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        KeepsPasswords = false;
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        _ = (await NextAttemptAsync(cancellationToken)).AskPasswordAsync();
        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Refused);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    public async Task ThatGotNoVerdict_IsNotOfferedAgainForTheSameDrop(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        var next = await NextAttemptAsync(cancellationToken);
        await TextOfAsync(next.AskPasswordAsync());
        next.Fail(EndReason.ConnectionLost);

        _ = (await NextAttemptAsync(cancellationToken)).AskPasswordAsync();

        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    public async Task Locked_WaitsForTheUnlock_AndSignsIn(CancellationToken cancellationToken)
    {
        SavedPasswords.Lock();
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingUnlock>(cancellationToken);

        SavedPasswords.Unlock();

        await Assert.That(await TextOfAsync(asked)).IsEqualTo(Password);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
    }

    [Test]
    public async Task Locked_TheUserCanTypeThePasswordOfTheHost(CancellationToken cancellationToken)
    {
        SavedPasswords.Lock();
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await Assert.That(session.SkipSavedPassword).Throws<WrongStateException>();
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingUnlock>(cancellationToken);

        session.SkipSavedPassword();

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: false, SavedPasswordProblem.Closed));
        session.AnswerPassword("typed");
        await Assert.That(await TextOfAsync(asked)).IsEqualTo("typed");
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        // After a drop it does not ask for the master password again.
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        _ = (await NextAttemptAsync(cancellationToken)).AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
    }

    [Test]
    public async Task Close_WhileItWaitsForTheUnlock_EndsTheSession(CancellationToken cancellationToken)
    {
        SavedPasswords.Lock();
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingUnlock>(cancellationToken);

        await Sessions.CloseAsync(session.Id);

        await Assert.That(async () => await asked).Throws<OperationCanceledException>();
        await NextAsync<SessionStatus.Ended>(cancellationToken);
    }

    [Test]
    [Arguments("missing", SavedPasswordProblem.Missing)]
    [Arguments("other", SavedPasswordProblem.OtherHost)]
    public async Task ThatCannotBeUsed_AsksTheUser_AndSaysWhy(string id, SavedPasswordProblem expected, CancellationToken cancellationToken)
    {
        SavedPasswords.Add("other", Password, new HostPlace("web-02", 22));
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: id);

        _ = attempt.AskPasswordAsync();

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Saved).IsEqualTo(expected);
    }

    [Test]
    public async Task Question_ThatPlainlyAsksForAPassword_IsAnswered_ButOnlyTheFirst(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await Assert.That(await attempt.AskQuestionAsync("Password: ")).IsEquivalentTo([Password]);

        var code = attempt.AskQuestionAsync("Password:");

        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Saved).IsNull();
        session.AnswerQuestions(["123456"]);
        await Assert.That(await code).IsEquivalentTo(["123456"]);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        // The answer that was wrong can be the second one, so nobody says that the saved password was refused.
        attempt.Refuse();
        _ = attempt.AskQuestionAsync("Password:", again: true);
        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Saved).IsNull();
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    public async Task Question_AfterAnotherOne_IsForTheUser(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var code = attempt.AskQuestionAsync("Code:");
        await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        session.AnswerQuestions(["123456"]);
        await code;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        _ = attempt.AskQuestionAsync("Password:");

        await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(0);
    }

    [Test]
    public async Task Question_WhoseSavedAnswerIsRefused_AsksTheUser(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await attempt.AskQuestionAsync("Password:");

        attempt.Refuse();
        _ = attempt.AskQuestionAsync("Password:", again: true);

        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Refused);
    }

    [Test]
    public async Task Question_AfterAnotherOne_IsForTheUser_AlsoWhenTheHostAsksAgain(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        foreach (var (question, again) in new[] { ("Code:", false), ("Password:", false), ("Code:", true) })
        {
            var asked = attempt.AskQuestionAsync(question, again);
            await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
            session.AnswerQuestions(["typed"]);
            await asked;
            await NextAsync<SessionStatus.Connecting>(cancellationToken);
        }

        _ = attempt.AskQuestionAsync("Password:", again: true);

        await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(0);
    }

    [Test]
    public async Task Question_WhoseSavedAnswerIsRefused_CountsForTheNextWayToSignInToo(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await attempt.AskQuestionAsync("Password:");

        attempt.Refuse();
        var asked = attempt.AskPasswordAsync();

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Refused);
        session.AnswerPassword("typed");
        await TextOfAsync(asked);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        _ = (await NextAttemptAsync(cancellationToken)).AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    public async Task Typed_ThatIsRefused_IsNotBlamedOnTheSavedOne(CancellationToken cancellationToken)
    {
        // A host that wants an answer to its question and a password as well.
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await attempt.AskQuestionAsync("Password:");
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword("typed");
        await TextOfAsync(asked);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        attempt.Refuse();
        _ = attempt.AskPasswordAsync(again: true);

        await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: true));
    }

    [Test]
    [Arguments(true)]
    [Arguments(false)]
    public async Task Typed_ThatIsRefusedAfterTheSavedOne_IsWhatTheUserIsTold(bool asksQuestions, CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        if (asksQuestions)
        {
            await attempt.AskQuestionAsync("Password:");
            attempt.Refuse();
            var asked = attempt.AskQuestionAsync("Password:", again: true);
            await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Refused);
            session.AnswerQuestions(["typed"]);
            await asked;
            await NextAsync<SessionStatus.Connecting>(cancellationToken);

            attempt.Refuse();
            _ = attempt.AskQuestionAsync("Password:", again: true);

            await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Saved).IsNull();
        }
        else
        {
            await TextOfAsync(attempt.AskPasswordAsync());
            attempt.Refuse();
            var asked = attempt.AskPasswordAsync(again: true);
            await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Refused);
            session.AnswerPassword("typed");
            await TextOfAsync(asked);
            await NextAsync<SessionStatus.Connecting>(cancellationToken);

            attempt.Refuse();
            _ = attempt.AskPasswordAsync(again: true);

            await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: true));
        }

        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    private static async Task<string> TextOfAsync(Task<Secret> offered)
    {
        using var password = await offered;
        return Encoding.UTF8.GetString(password.Bytes.Span);
    }
}
