using System.Text;

namespace Thirl.Sessions.Tests;

/// <summary>When a session signs in with a saved password, and when it asks the user.</summary>
[Timeout(30_000)]
public sealed class SavedPasswordTests : SessionScenario
{
    private const string Id = "one";
    private const string Password = "saved \u00e9";

    /// <summary>A host that the password was not chosen for.</summary>
    private const string Other = "deploy@web-02";

    private static readonly SavedPasswordVersion _refused = new(Id, Id, 0);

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

        await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: true, SavedPasswordProblem.Refused, Refused: _refused));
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
    public async Task ThatIsMissing_AsksTheUser_AndSaysWhy(CancellationToken cancellationToken)
    {
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: "missing");

        _ = attempt.AskPasswordAsync();

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Missing);
    }

    [Test]
    public async Task ForAnotherHost_IsSentOnceTheUserAgrees_AndTheNextTimeAtOnce(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        await Assert.That(() => session.UseSavedPassword(isHostConfirmed: true)).Throws<WrongStateException>();
        var asked = attempt.AskPasswordAsync();
        await Assert.That((await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken)).Question).IsEqualTo(new SavedPasswordQuestion(Id, Address(Other).Place, IsOtherHost: true, WasRefused: false));
        await Assert.That(() => session.UseSavedPassword(isHostConfirmed: false)).Throws<WrongStateException>();
        await Assert.That(SavedPasswords.Taken).IsEqualTo(0);

        session.UseSavedPassword(isHostConfirmed: true);

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That(await TextOfAsync(asked)).IsEqualTo(Password);
        attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        var (_, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        await Assert.That(await TextOfAsync(second.AskPasswordAsync())).IsEqualTo(Password);
    }

    [Test]
    public async Task ForAnotherHost_TheUserCanTypeInstead_AndIsNotAskedAgain(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);

        session.SkipSavedPassword();

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: false));
        session.AnswerPassword("typed");
        await Assert.That(await TextOfAsync(asked)).IsEqualTo("typed");
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        _ = (await NextAttemptAsync(cancellationToken)).AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(0);
    }

    [Test]
    public async Task ForAnotherHost_ThatTheUserTypesFor_IsNotSent_AlsoWhenAnotherTabAgreed(CancellationToken cancellationToken)
    {
        var (first, firstAttempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        _ = firstAttempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);
        var (second, secondAttempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        _ = secondAttempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);
        first.UseSavedPassword(isHostConfirmed: true);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        second.SkipSavedPassword();

        // At once, although the first one still waits for its host.
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    public async Task Locked_ThatTheUserTypesFor_IsNotSentLater_WhenItIsOpen(CancellationToken cancellationToken)
    {
        SavedPasswords.Lock();
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingUnlock>(cancellationToken);
        session.SkipSavedPassword();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword("typed");
        await TextOfAsync(asked);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        SavedPasswords.Unlock();

        attempt.Refuse();
        _ = attempt.AskPasswordAsync(again: true);

        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(0);
    }

    [Test]
    public async Task ThatIsRefusedTogetherWithACode_IsSentToNoOther_UntilTheUserSaysSo(CancellationToken cancellationToken)
    {
        // Many hosts ask for the code also after a wrong password, and only then say no.
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await attempt.AskQuestionAsync("Password:");
        var code = attempt.AskQuestionAsync("Code:");
        await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        session.AnswerQuestions(["123456"]);
        await code;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        attempt.Refuse();

        await Assert.That(SavedPasswords.IsRefused(Id)).IsTrue();
    }

    [Test]
    public async Task ThatOneWayToSignInTook_IsNotRefused_WhenTheNextOneIs(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(attempt.AskPasswordAsync());
        var code = attempt.AskQuestionAsync("Code:");
        await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        session.AnswerQuestions(["123456"]);
        await code;

        attempt.Refuse();

        await Assert.That(SavedPasswords.IsRefused(Id)).IsFalse();
    }

    [Test]
    public async Task ThatIsRefusedAfterTheUserClosedTheSession_IsSentToNoOther(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(attempt.AskPasswordAsync());
        await Sessions.CloseAsync(session.Id);

        attempt.Refuse();

        await Assert.That(SavedPasswords.IsRefused(Id)).IsTrue();
    }

    [Test]
    public async Task AskedForAfterTheHostLetTheUserIn_DoesNotKeepTheOthersWaiting(CancellationToken cancellationToken)
    {
        // A host that asks and accepts in one breath.
        var (_, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        await Assert.That(async () => await attempt.AskPasswordAsync()).Throws<OperationCanceledException>();

        var (_, next) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);

        await Assert.That(await TextOfAsync(next.AskPasswordAsync())).IsEqualTo(Password);
    }

    [Test]
    public async Task ForAnotherHost_IsNotSent_WhenThatCannotBeSaved(CancellationToken cancellationToken)
    {
        SavedPasswords.AllowProblem = SavedPasswordProblem.Unavailable;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        _ = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);

        session.UseSavedPassword(isHostConfirmed: true);

        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Saved).IsEqualTo(SavedPasswordProblem.Unavailable);
    }

    [Test]
    public async Task Closed_CannotBeUsedWithoutTheMasterPassword(CancellationToken cancellationToken)
    {
        SavedPasswords.Lock();
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        _ = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingUnlock>(cancellationToken);

        await Assert.That(() => session.UseSavedPassword(isHostConfirmed: true)).Throws<WrongStateException>();
    }

    [Test]
    public async Task RefusedByOneHost_IsSentToNoOther_UntilTheUserSaysSo(CancellationToken cancellationToken)
    {
        SavedPasswords.Add(Id, Password, Address(Other).Place);
        await SavedPasswords.AllowAsync(Id, Address().Place, knowsOfRefusal: false, cancellationToken);
        var (_, first) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(first.AskPasswordAsync());
        first.Refuse();

        var (session, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        var asked = second.AskPasswordAsync();

        await Assert.That((await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken)).Question).IsEqualTo(new SavedPasswordQuestion(Id, Address(Other).Place, IsOtherHost: false, WasRefused: true));
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
        session.UseSavedPassword(isHostConfirmed: false);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await Assert.That(await TextOfAsync(asked)).IsEqualTo(Password);
        await Assert.That(SavedPasswords.IsRefused(Id)).IsFalse();
    }

    [Test]
    [Arguments(true)]
    [Arguments(false)]
    public async Task RefusedBefore_AndDeclined_IsNamedOnlyWhereItMayGo(bool isKnownHost, CancellationToken cancellationToken)
    {
        if (isKnownHost)
        {
            await SavedPasswords.AllowAsync(Id, Address(Other).Place, knowsOfRefusal: false, cancellationToken);
        }

        await SavedPasswords.RefuseAsync(_refused);
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        _ = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);

        session.SkipSavedPassword();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        await Assert.That((await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).Refused).IsEqualTo(isKnownHost ? _refused : null);
    }

    [Test]
    public async Task TwoHosts_GetItOneAfterTheOther_SoThatAWrongOneIsTriedOnce(CancellationToken cancellationToken)
    {
        await SavedPasswords.AllowAsync(Id, Address(Other).Place, knowsOfRefusal: false, cancellationToken);
        var (_, first) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var (_, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        await TextOfAsync(first.AskPasswordAsync());
        var waiting = second.AskPasswordAsync();
        await Task.Delay(50, cancellationToken);
        await Assert.That(waiting.IsCompleted).IsFalse();
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);

        first.Refuse();

        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);
        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    [Arguments(true)]
    [Arguments(false)]
    public async Task TwoHosts_TheSecondGetsIt_OnceTheFirstIsDone(bool isAccepted, CancellationToken cancellationToken)
    {
        await SavedPasswords.AllowAsync(Id, Address(Other).Place, knowsOfRefusal: false, cancellationToken);
        var (_, first) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var (_, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        await TextOfAsync(first.AskPasswordAsync());
        var waiting = second.AskPasswordAsync();

        if (isAccepted)
        {
            first.Accept(Key);
        }
        else
        {
            // Nobody knows whether it was right.
            first.Fail(EndReason.ConnectionLost);
        }

        await Assert.That(await TextOfAsync(waiting)).IsEqualTo(Password);
    }

    [Test]
    [Arguments(0, false)]
    [Arguments(61, true)]
    public async Task ManyHosts_GetItAtOnce_WhileItWasAcceptedJustNow(int seconds, bool hasToWait, CancellationToken cancellationToken)
    {
        await SavedPasswords.AllowAsync(Id, Address(Other).Place, knowsOfRefusal: false, cancellationToken);
        var (_, first) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(first.AskPasswordAsync());
        first.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        Time.Pass(TimeSpan.FromSeconds(seconds));
        var (_, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        var (_, third) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(second.AskPasswordAsync());

        var last = third.AskPasswordAsync();

        await Task.WhenAny(last, Task.Delay(100, cancellationToken));
        await Assert.That(last.IsCompleted).IsEqualTo(!hasToWait);
    }

    [Test]
    public async Task ASessionThatIsClosed_LetsTheNextOneTry(CancellationToken cancellationToken)
    {
        await SavedPasswords.AllowAsync(Id, Address(Other).Place, knowsOfRefusal: false, cancellationToken);
        var (closing, first) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var (_, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        await TextOfAsync(first.AskPasswordAsync());
        var waiting = second.AskPasswordAsync();

        await Sessions.CloseAsync(closing.Id);

        await Assert.That(await TextOfAsync(waiting)).IsEqualTo(Password);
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

            await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: true, Refused: _refused));
        }

        await Assert.That(SavedPasswords.Taken).IsEqualTo(1);
    }

    [Test]
    public async Task Refused_ThatTheUserPutRight_IsOfferedAgainAfterADrop(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(attempt.AskPasswordAsync());
        attempt.Refuse();
        await TypeAsync(session, attempt, "new", cancellationToken, again: true);
        var shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        await Assert.That(session.RefusedPassword).IsEqualTo(_refused);
        SavedPasswords.Replace(Id, "new");

        session.AdoptSavedPassword(Id);

        await Assert.That(session.RefusedPassword).IsNull();
        shell.End(EndReason.ConnectionLost);
        await Assert.That(await TextOfAsync((await NextAttemptAsync(cancellationToken)).AskPasswordAsync())).IsEqualTo("new");
    }

    [Test]
    public async Task Replaced_JustAfterAHostAcceptedIt_IsTriedByOneSessionAtATimeAgain(CancellationToken cancellationToken)
    {
        await SavedPasswords.AllowAsync(Id, Address(Other).Place, knowsOfRefusal: false, cancellationToken);
        var (_, first) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(first.AskPasswordAsync());
        first.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        SavedPasswords.Replace(Id, "a typing mistake");

        var (_, second) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var (_, third) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id, address: Other);
        await TextOfAsync(second.AskPasswordAsync());
        var waiting = third.AskPasswordAsync();
        await Task.Delay(50, cancellationToken);

        await Assert.That(waiting.IsCompleted).IsFalse();
        second.Refuse();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);
    }

    [Test]
    public async Task Declined_AndPutRight_IsOfferedAfterADrop(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;
        await SavedPasswords.RefuseAsync(_refused);
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        var asked = attempt.AskPasswordAsync();
        await NextAsync<SessionStatus.AwaitingSavedPassword>(cancellationToken);
        session.SkipSavedPassword();
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword("new");
        await TextOfAsync(asked);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        var shell = attempt.Accept(Key);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        SavedPasswords.Replace(Id, "new");

        session.AdoptSavedPassword(Id);

        shell.End(EndReason.ConnectionLost);
        await Assert.That(await TextOfAsync((await NextAttemptAsync(cancellationToken)).AskPasswordAsync())).IsEqualTo("new");
    }

    [Test]
    public async Task Refused_ThatWasReplacedInTheMeantime_IsNoLongerNamed_AndLeavesTheNewOneAlone(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await TextOfAsync(attempt.AskPasswordAsync());
        SavedPasswords.Replace(Id, "new");

        attempt.Refuse();

        await Assert.That(SavedPasswords.IsRefused(Id)).IsFalse();
        var asked = attempt.AskPasswordAsync(again: true);
        await Assert.That(await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken)).IsEqualTo(new SessionStatus.AwaitingPassword(Again: true));
        session.AnswerPassword("typed");
        await TextOfAsync(asked);
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        await Assert.That(await TextOfAsync((await NextAttemptAsync(cancellationToken)).AskPasswordAsync())).IsEqualTo("new");
    }

    [Test]
    public async Task RefusedTogetherWithACode_IsNamed_ButNotCalledWrong(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken, savedPasswordId: Id);
        await attempt.AskQuestionAsync("Password:");
        var code = attempt.AskQuestionAsync("Code:");
        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).Refused).IsNull();
        session.AnswerQuestions(["1"]);
        await code;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);

        attempt.Refuse();
        _ = attempt.AskQuestionAsync("Password:", again: true);

        var asked = await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken);
        await Assert.That(asked.Saved).IsNull();
        await Assert.That(asked.Refused).IsEqualTo(_refused);
        await Assert.That(asked.CanSave).IsTrue();
    }

    private static async Task<string> TextOfAsync(Task<Secret> offered)
    {
        using var password = await offered;
        return Encoding.UTF8.GetString(password.Bytes.Span);
    }
}
