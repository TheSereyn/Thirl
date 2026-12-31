using System.Text;

namespace Thirl.Sessions.Tests;

/// <summary>A password that the user typed at a sign-in and wants to save. Only one that the host accepted counts.</summary>
[Timeout(30_000)]
public sealed class PasswordToSaveTests : SessionScenario
{
    [Test]
    public async Task Typed_CanBeSaved_OnceTheHostAcceptedIt(CancellationToken cancellationToken)
    {
        KeepsPasswords = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerAsync(session, attempt, "typed", save: true, cancellationToken);
        await Assert.That(session.ReadPasswordToSave).Throws<WrongStateException>();

        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsTrue();
        await Assert.That(TextOf(session.ReadPasswordToSave())).IsEqualTo("typed");
        await Assert.That(session.Address).IsEqualTo(Address());
        session.ForgetPasswordToSave();
        await Assert.That(session.ReadPasswordToSave).Throws<WrongStateException>();
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task Typed_WithoutTheWishToSaveIt_CannotBeSaved(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerAsync(session, attempt, "typed", save: false, cancellationToken);

        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsFalse();
        await Assert.That(session.ReadPasswordToSave).Throws<WrongStateException>();
    }

    [Test]
    public async Task ThatTheHostRefused_IsForgotten(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerAsync(session, attempt, "wrong", save: true, cancellationToken);
        attempt.Refuse();
        await AnswerAsync(session, attempt, "right", save: false, cancellationToken, again: true);

        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsFalse();
    }

    [Test]
    public async Task ThatTheHostTook_IsKept_WhenACodeAfterItWasWrong(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerAsync(session, attempt, "typed", save: true, cancellationToken);
        await AnswerQuestionAsync(session, attempt, "Code:", "1", save: false, cancellationToken);
        attempt.Refuse();
        await AnswerQuestionAsync(session, attempt, "Code:", "2", save: false, cancellationToken, again: true);

        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsTrue();
        await Assert.That(TextOf(session.ReadPasswordToSave())).IsEqualTo("typed");
    }

    [Test]
    public async Task Answer_ToAQuestionForThePassword_CanBeSaved_ButNoOther(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await Assert.That(await AnswerQuestionAsync(session, attempt, "Password:", "typed", save: true, cancellationToken)).IsTrue();

        // The second one can be for a code, whatever the host calls it.
        var second = attempt.AskQuestionAsync("Password:");
        await Assert.That((await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).CanSave).IsFalse();
        await Assert.That(() => session.AnswerQuestions(["123456"], save: true)).Throws<WrongStateException>();
        session.AnswerQuestions(["123456"]);
        await second;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsTrue();
        await Assert.That(TextOf(session.ReadPasswordToSave())).IsEqualTo("typed");
    }

    [Test]
    public async Task Answer_ThatWasRefusedWithACode_IsForgotten_AndTheNextOneCanBeSaved(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerQuestionAsync(session, attempt, "Password:", "wrong", save: true, cancellationToken);
        await AnswerQuestionAsync(session, attempt, "Code:", "1", save: false, cancellationToken);
        attempt.Refuse();
        await Assert.That(await AnswerQuestionAsync(session, attempt, "Password:", "right", save: true, cancellationToken, again: true)).IsTrue();
        await AnswerQuestionAsync(session, attempt, "Code:", "2", save: false, cancellationToken);

        attempt.Accept(Key);

        await NextAsync<SessionStatus.Connected>(cancellationToken);
        await Assert.That(TextOf(session.ReadPasswordToSave())).IsEqualTo("right");
    }

    [Test]
    public async Task Answer_ThatHasExpired_IsNotSaved(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerQuestionAsync(session, attempt, "Password:", "old", save: true, cancellationToken);
        await AnswerQuestionAsync(session, attempt, "New password:", "new", save: false, cancellationToken);
        await AnswerQuestionAsync(session, attempt, "Retype new password:", "new", save: false, cancellationToken);

        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsFalse();
        await Assert.That(session.ReadPasswordToSave).Throws<WrongStateException>();
    }

    [Test]
    public async Task Accepted_WaitsForTheUser_AlsoOverADrop(CancellationToken cancellationToken)
    {
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerAsync(session, attempt, "typed", save: true, cancellationToken);
        attempt.Accept(Key).End(EndReason.ConnectionLost);
        await NextAsync<SessionStatus.Connected>(cancellationToken);
        var next = await NextAttemptAsync(cancellationToken);
        using var kept = await next.AskPasswordAsync();

        next.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsTrue();
        await Sessions.CloseAsync(session.Id);
        await Assert.That(Guard.Held).IsEqualTo(0);
    }

    [Test]
    public async Task WhereNoKeyCanBeProtected_IsNotHeld_ButTheUserIsStillTold(CancellationToken cancellationToken)
    {
        Guard.CanProtect = false;
        var (session, attempt) = await ConnectToSignInAsync(cancellationToken);
        await AnswerAsync(session, attempt, "typed", save: true, cancellationToken);

        attempt.Accept(Key);

        await Assert.That((await NextAsync<SessionStatus.Connected>(cancellationToken)).CanSavePassword).IsTrue();
        await Assert.That(session.ReadPasswordToSave()).IsNull();
    }

    private async Task AnswerAsync(Session session, TestHost.Attempt attempt, string password, bool save, CancellationToken cancellationToken, bool again = false)
    {
        var asked = attempt.AskPasswordAsync(again);
        await NextAsync<SessionStatus.AwaitingPassword>(cancellationToken);
        session.AnswerPassword(password, save);
        using var sent = await asked;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
    }

    /// <returns>Whether the session offered to save the answer.</returns>
    private async Task<bool> AnswerQuestionAsync(Session session, TestHost.Attempt attempt, string question, string answer, bool save, CancellationToken cancellationToken, bool again = false)
    {
        var asked = attempt.AskQuestionAsync(question, again);
        var canSave = (await NextAsync<SessionStatus.AwaitingAnswers>(cancellationToken)).CanSave;
        session.AnswerQuestions([answer], save);
        await asked;
        await NextAsync<SessionStatus.Connecting>(cancellationToken);
        return canSave;
    }

    private static string? TextOf(Secret? password)
    {
        using (password)
        {
            return password is null ? null : Encoding.UTF8.GetString(password.Bytes.Span);
        }
    }
}
