using Renci.SshNet.Common;
using Thirl.Sessions;
using Thirl.Ssh;

namespace Thirl.Engine.Tests;

/// <summary>
/// What a real OpenSSH server cannot show: it asks one question at a time, and always waits for the answer.
/// </summary>
public sealed class QuestionSignInTests
{
    [Test]
    public async Task Answer_SeveralQuestionsAtOnce_GivesEachItsOwn()
    {
        using var lost = new CancellationTokenSource();
        using var progress = new SignInProgress(TimeSpan.FromSeconds(20), lost, CancellationToken.None);
        var asked = new List<HostQuestions>();
        using var signIn = new QuestionSignIn("deploy", progress, (questions, _) =>
        {
            asked.Add(questions);
            return Task.FromResult<IReadOnlyList<string>>([.. questions.Questions.Select(question => $"to {question.Text}")]);
        });
        AuthenticationPrompt device = new(0, true, "Device:");
        AuthenticationPrompt code = new(1, false, "Code:");

        signIn.Answer(new AuthenticationPromptEventArgs("deploy", "Two steps", "", []), again: false);
        signIn.Answer(new AuthenticationPromptEventArgs("deploy", "", "", [device, code]), again: false);

        await Assert.That(asked).Count().IsEqualTo(1);
        await Assert.That(asked[0].Instruction).IsEqualTo("Two steps");
        await Assert.That((device.Response, code.Response)).IsEqualTo(("to Device:", "to Code:"));
    }

    [Test]
    public async Task Ask_WhenTheHostDecidesFirst_StopsAsking(CancellationToken cancellationToken)
    {
        using var lost = new CancellationTokenSource();
        using var progress = new SignInProgress(TimeSpan.FromSeconds(20), lost, CancellationToken.None);
        var isAsked = new TaskCompletionSource();
        var asking = Task.Run(() => progress.Ask(async token =>
        {
            isAsked.SetResult();
            await Task.Delay(Timeout.Infinite, token);
            return "";
        }), cancellationToken);
        await isAsked.Task;

        await Assert.That(() => progress.Ask(_ => Task.FromResult(""))).Throws<SshAuthenticationException>();
        progress.Decided();

        await Assert.That(async () => await asking.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken)).Throws<OperationCanceledException>();
    }
}
