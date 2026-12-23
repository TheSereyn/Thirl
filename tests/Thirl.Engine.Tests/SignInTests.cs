namespace Thirl.Engine.Tests;

/// <summary>Every way to sign in, against a real OpenSSH server.</summary>
[RequiresOpenSshServer]
public sealed class SignInTests
{
    [Test]
    public async Task Password_AfterAWrongOne_CanBeTriedAgain(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient();
        var session = await engine.OpenToPasswordAsync(server, cancellationToken);
        var first = await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
        await Assert.That(first.GetProperty("again").GetBoolean()).IsFalse();

        await AnswerPasswordAsync(engine, session, "wrong", cancellationToken);
        var second = await engine.WaitForAsync(session, "awaitingPassword", cancellationToken, times: 2);
        await Assert.That(second.GetProperty("again").GetBoolean()).IsTrue();
        await AnswerPasswordAsync(engine, session, server.Password, cancellationToken);

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task Password_WrongUntilTheHostAllowsNoMore_EndsTheAttempt(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--option", "MaxAuthTries 3");
        await using var engine = new EngineClient();
        var session = await engine.OpenToPasswordAsync(server, cancellationToken);

        for (var attempt = 1; attempt <= 3; attempt++)
        {
            await engine.WaitForAsync(session, "awaitingPassword", cancellationToken, times: attempt);
            await AnswerPasswordAsync(engine, session, "not-the-password", cancellationToken);
        }

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("signInFailed");
        await Assert.That(ended.GetRawText()).DoesNotContain("not-the-password");
    }

    [Test]
    public async Task Questions_OfAHostThatTakesNothingElse_AreAskedInOrder(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--questions", "yes");
        await using var engine = new EngineClient();
        var session = await OpenToQuestionsAsync(engine, server, cancellationToken);

        var device = await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken);
        await Assert.That(device.GetProperty("instruction").GetString()).Contains("Use the code from your app.");
        await Assert.That(device.GetProperty("questions").GetRawText()).IsEqualTo("""[{"text":"Name of your device:","isVisible":true}]""");
        await AnswerAsync(engine, session, "phone", cancellationToken);

        var code = await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken, times: 2);
        await Assert.That(code.GetProperty("questions").GetRawText()).IsEqualTo("""[{"text":"Code:","isVisible":false}]""");
        await Assert.That(code.GetProperty("instruction").GetString()).IsEmpty();
        await AnswerAsync(engine, session, "246810", cancellationToken);

        var password = await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken, times: 3);
        await Assert.That(password.GetProperty("questions").GetRawText()).IsEqualTo("""[{"text":"Password:","isVisible":false}]""");
        await AnswerAsync(engine, session, server.Password, cancellationToken);

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task Questions_AfterAWrongAnswer_StartAgain(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--questions", "yes");
        await using var engine = new EngineClient();
        var session = await OpenToQuestionsAsync(engine, server, cancellationToken);

        await AnswerAsync(engine, session, "phone", cancellationToken);
        await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken, times: 2);
        await AnswerAsync(engine, session, "000000", cancellationToken);

        var again = await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken, times: 3);
        await Assert.That(again.GetProperty("again").GetBoolean()).IsTrue();
        await Assert.That(again.GetRawText()).Contains("Name of your device:");
        string[] right = ["phone", "246810", server.Password];
        foreach (var (index, answer) in right.Index())
        {
            await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken, times: index + 3);
            await AnswerAsync(engine, session, answer, cancellationToken);
        }

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task Questions_WhileTheUserThinks_DoNotRunOutOfTime(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--questions", "yes");
        await using var engine = new EngineClient(stepLimit: TimeSpan.FromSeconds(3));
        var session = await OpenToQuestionsAsync(engine, server, cancellationToken);

        await Task.Delay(TimeSpan.FromSeconds(5), cancellationToken);
        await AnswerAsync(engine, session, "phone", cancellationToken);

        await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken, times: 2);
    }

    [Test]
    public async Task Questions_WhenTheHostStopsAfterAnAnswer_EndsInTime(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--questions", "yes");
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient(stepLimit: TimeSpan.FromSeconds(3));
        var session = await OpenToQuestionsAsync(engine, server, cancellationToken, relay.Port);

        relay.FallSilent();
        await AnswerAsync(engine, session, "246810", cancellationToken);

        await Assert.That((await engine.WaitForAsync(session, "ended", cancellationToken)).GetProperty("reason").GetString()).IsEqualTo("noAnswer");
    }

    [Test]
    public async Task Questions_WhenTheHostStopsWaiting_SayTheConnectionWasLost(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--questions", "yes", "--option", "LoginGraceTime 2");
        await using var engine = new EngineClient();
        var session = await OpenToQuestionsAsync(engine, server, cancellationToken);

        await Assert.That((await engine.WaitForAsync(session, "ended", cancellationToken)).GetProperty("reason").GetString()).IsEqualTo("connectionLost");
    }

    [Test]
    public async Task Open_WhenTheHostTakesOnlyKeys_NamesWhatItWants(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--option", "PasswordAuthentication no");
        await using var engine = new EngineClient();
        var session = await engine.OpenAsync(server.Address, cancellationToken);
        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);

        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("noSupportedSignIn");
        await Assert.That(ended.GetProperty("signInMethods").GetRawText()).IsEqualTo("""["publickey"]""");
        await Assert.That(engine.StatesOf(session)).DoesNotContain("awaitingPassword");
    }

    private static async Task<string> OpenToQuestionsAsync(EngineClient engine, OpenSshServer server, CancellationToken cancellationToken, int? port = null)
    {
        var session = await engine.OpenAsync($"{server.User}@127.0.0.1:{port ?? server.Port}", cancellationToken);
        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken);
        await engine.WaitForAsync(session, "awaitingAnswers", cancellationToken);
        return session;
    }

    private static async Task AnswerPasswordAsync(EngineClient engine, string session, string password, CancellationToken cancellationToken)
    {
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password }, cancellationToken);
    }

    private static async Task AnswerAsync(EngineClient engine, string session, string answer, CancellationToken cancellationToken)
    {
        await engine.CallAsync("session/answerQuestions", new { sessionId = session, answers = new[] { answer } }, cancellationToken);
    }
}
