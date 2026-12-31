using System.Diagnostics.CodeAnalysis;
using Renci.SshNet;
using Renci.SshNet.Common;
using Thirl.Sessions;
using Session = Renci.SshNet.Session;

namespace Thirl.Ssh;

/// <summary>
/// Signs in with answers to the host's own questions, which SSH calls keyboard-interactive. Starts again
/// while an answer is wrong and the host allows more attempts.
/// </summary>
internal sealed class QuestionSignIn(string username, SignInProgress progress, Func<HostQuestions, CancellationToken, Task<IReadOnlyList<string>>> ask, Action refused) : AuthenticationMethod(username)
{
    /// <summary>What the host said since its last question.</summary>
    private string _said = "";

    public override string Name => "keyboard-interactive";

    [SuppressMessage("Reliability", "CA2000", Justification = "SSH.NET answers on another thread, which can use the method after it has returned. A disposed one would then crash the engine.")]
    public override AuthenticationResult Authenticate(Session session)
    {
        progress.Follow(session);

        // SSH.NET would count the time that the user needs. The progress has a limit of its own, which does not.
        var limit = session.ConnectionInfo.Timeout;
        session.ConnectionInfo.Timeout = Timeout.InfiniteTimeSpan;
        try
        {
            for (var again = false; ; again = true)
            {
                var asked = false;
                var method = new KeyboardInteractiveAuthenticationMethod(Username);
                method.AuthenticationPrompt += (_, request) =>
                {
                    asked |= request.Prompts.Count > 0;
                    Answer(request, again);
                };
                progress.AwaitVerdict();
                var result = method.Authenticate(session);
                progress.Decided();
                AllowedAuthentications = method.AllowedAuthentications;
                if (result == AuthenticationResult.Failure && asked)
                {
                    refused();
                }

                // A host that refuses without a question would do so for ever. Then the next method gets its turn.
                if (result != AuthenticationResult.Failure || !asked || !AllowedAuthentications.Contains(Name))
                {
                    return result;
                }
            }
        }
        finally
        {
            session.ConnectionInfo.Timeout = limit;
        }
    }

    internal void Answer(AuthenticationPromptEventArgs request, bool again)
    {
        var questions = HostQuestions.Create($"{_said}\n{request.Instruction}", request.Prompts.Select(prompt => new HostQuestion(prompt.Request, prompt.IsEchoed)), again);
        // OpenSSH sends an explanation on its own, before the question it belongs to. The answer to that is
        // empty, and the user sees the two together.
        _said = questions.Questions.Count == 0 ? questions.Instruction : "";
        if (questions.Questions.Count == 0)
        {
            return;
        }

        var answers = progress.Ask(cancellationToken => ask(questions, cancellationToken));
        foreach (var (prompt, answer) in request.Prompts.Zip(answers))
        {
            prompt.Response = answer;
        }
    }
}
