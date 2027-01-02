using System.Text.Json;

namespace Thirl.Engine.Tests;

/// <summary>Signing in with a real SSH agent of OpenSSH, to a real OpenSSH server.</summary>
[RequiresOpenSshServer]
public sealed class AgentSignInTests
{
    [Test]
    [Arguments("ed25519")]
    [Arguments("ecdsa")]
    [Arguments("rsa")]
    public async Task AKeyOfTheAgent_SignsIn(string type, CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        var (_, publicKey) = await agent.AddKeyAsync(type, cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "PasswordAuthentication no");
        await using var engine = new EngineClient(agentSocket: agent.Socket);

        var session = await engine.OpenWithAgentAsync(server, cancellationToken);

        await engine.WaitForAsync(session, "connected", cancellationToken);
        await engine.WriteAsync(session, "echo $((20 + 22))\n", cancellationToken);
        await engine.ReadUntilAsync(session, "42", cancellationToken);
    }

    [Test]
    public async Task WithoutAChoice_EachKeyIsTried(CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        await agent.AddKeyAsync("ed25519", cancellationToken);
        await agent.AddKeyAsync("rsa", cancellationToken);
        var (_, publicKey) = await agent.AddKeyAsync("ecdsa", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey);
        await using var engine = new EngineClient(agentSocket: agent.Socket);

        var session = await engine.OpenWithAgentAsync(server, cancellationToken);

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task AChosenKey_IsTheOnlyOneThatTheHostSees(CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        await agent.AddKeyAsync("ed25519", cancellationToken, "-a");
        var (chosen, publicKey) = await agent.AddKeyAsync("ed25519", cancellationToken, "-b");
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "MaxAuthTries 1");
        await using var engine = new EngineClient(agentSocket: agent.Socket);

        var session = await engine.OpenWithAgentAsync(server, cancellationToken, chosen);

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task AfterADrop_TheAgentSignsInAgain_WithoutAsking(CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        var (_, publicKey) = await agent.AddKeyAsync("ed25519", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey);
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient(agentSocket: agent.Socket);
        var session = await engine.OpenWithAgentAsync(server, cancellationToken, port: relay.Port);
        await engine.WaitForAsync(session, "connected", cancellationToken);

        relay.Break();

        await engine.WaitForAsync(session, "connected", cancellationToken, times: 2);
        await Assert.That(engine.StatesOf(session)).DoesNotContain("awaitingPassword");
    }

    [Test]
    [Arguments("none", "agentNotRunning")]
    [Arguments("gone", "agentNotRunning")]
    [Arguments("frozen", "agentNotRunning")]
    [Arguments("empty", "agentEmpty")]
    [Arguments("other", "agentKeyMissing")]
    [Arguments("refused", "refused")]
    [Arguments("declined", "agentDeclined")]
    public async Task WhenTheAgentDoesNotSignIn_ThatIsSaid_AndThePasswordDoes(string kind, string expected, CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        var (fingerprint, publicKey) = await agent.AddKeyAsync("ed25519", cancellationToken, "", kind == "declined" ? ["-c"] : []);
        string[] arguments = kind == "refused" ? [] : ["--authorized-key", publicKey];
        await using var server = await OpenSshServer.StartAsync(arguments);
        if (kind is "empty" or "other")
        {
            await agent.RemoveKeysAsync(cancellationToken);
        }

        if (kind == "other")
        {
            await agent.AddKeyAsync("ecdsa", cancellationToken);
        }

        if (kind == "frozen")
        {
            await agent.FreezeAsync(cancellationToken);
        }

        await using var engine = new EngineClient(stepLimit: TimeSpan.FromSeconds(3), agentSocket: kind switch { "none" => null, "gone" => agent.Socket + "-gone", _ => agent.Socket });

        var session = await engine.OpenWithAgentAsync(server, cancellationToken, kind == "other" ? fingerprint : null);

        await Assert.That((await engine.WaitForAsync(session, "awaitingPassword", cancellationToken)).GetProperty("keyResult").GetString()).IsEqualTo(expected);
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task AfterAKeyThatTheUserDidNotAllow_TheNextOneIsTried(CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        var (_, asks) = await agent.AddKeyAsync("rsa", cancellationToken, "", "-c");
        var (_, publicKey) = await agent.AddKeyAsync("ed25519", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", $"{asks}\n{publicKey}");
        await using var engine = new EngineClient(agentSocket: agent.Socket);

        var session = await engine.OpenWithAgentAsync(server, cancellationToken);

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task TheUserHasTime_ToAllowTheKeyInTheAgent(CancellationToken cancellationToken)
    {
        // Longer than the host has for a step, which does not count here.
        var folder = Directory.CreateTempSubdirectory("thirl-");
        try
        {
            var slowYes = Path.Combine(folder.FullName, "yes");
            await File.WriteAllTextAsync(slowYes, "#!/bin/sh\nsleep 4\n", cancellationToken);
            await OpenSshTools.RunAsync("chmod", ["+x", slowYes], cancellationToken);
            await using var agent = await OpenSshAgent.StartAsync(cancellationToken, slowYes);
            var (_, publicKey) = await agent.AddKeyAsync("ed25519", cancellationToken, "", "-c");
            await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey);
            await using var engine = new EngineClient(stepLimit: TimeSpan.FromSeconds(2), agentSocket: agent.Socket);

            var session = await engine.OpenWithAgentAsync(server, cancellationToken);

            await engine.WaitForAsync(session, "connected", cancellationToken);
        }
        finally
        {
            folder.Delete(recursive: true);
        }
    }

    [Test]
    public async Task AHostThatHangsUpAfterTooManyKeys_IsSaid(CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        await agent.AddKeyAsync("ed25519", cancellationToken);
        await agent.AddKeyAsync("rsa", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--option", "MaxAuthTries 1");
        await using var engine = new EngineClient(agentSocket: agent.Socket);

        var session = await engine.OpenWithAgentAsync(server, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("signInFailed");
        await Assert.That(ended.GetProperty("keyResult").GetString()).IsEqualTo("refused");
    }

    [Test]
    [Arguments(false)]
    [Arguments(true)]
    public async Task AnRsaKey_ThatTheHostChecksWithSha1_SignsInOnlyWhenOlderAlgorithmsAreAllowed(bool isAllowed, CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        var (_, publicKey) = await agent.AddKeyAsync("rsa", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "PubkeyAcceptedAlgorithms ssh-rsa");
        await using var engine = new EngineClient(agentSocket: agent.Socket);

        var session = await engine.OpenWithAgentAsync(server, cancellationToken, allowsOlderAlgorithms: isAllowed);

        if (isAllowed)
        {
            var connected = await engine.WaitForAsync(session, "connected", cancellationToken);
            await Assert.That(connected.GetProperty("protection").GetProperty("olderAlgorithms").EnumerateArray().Select(name => name.GetString() ?? "")).IsEquivalentTo(["ssh-rsa"]);
        }
        else
        {
            await Assert.That((await engine.WaitForAsync(session, "awaitingPassword", cancellationToken)).GetProperty("keyResult").GetString()).IsEqualTo("refused");
        }
    }

    [Test]
    public async Task TheList_HasTheKeysOfTheAgent(CancellationToken cancellationToken)
    {
        await using var agent = await OpenSshAgent.StartAsync(cancellationToken);
        await using var engine = new EngineClient(agentSocket: agent.Socket);
        var empty = await ListAsync(engine, cancellationToken);
        var (first, _) = await agent.AddKeyAsync("ed25519", cancellationToken, "-work");
        var (second, _) = await agent.AddKeyAsync("rsa", cancellationToken, "-old");

        var list = await ListAsync(engine, cancellationToken);

        await Assert.That(empty.GetProperty("isRunning").GetBoolean()).IsTrue();
        await Assert.That(empty.GetProperty("keys").GetArrayLength()).IsEqualTo(0);
        await Assert.That(list.GetProperty("keys").EnumerateArray().Select(TextOf)).IsEquivalentTo([$"{first} ssh-ed25519 key-work", $"{second} ssh-rsa key-old"]);
    }

    [Test]
    public async Task TheList_SaysThatNoAgentIsRunning(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        await Assert.That((await ListAsync(engine, cancellationToken)).GetProperty("isRunning").GetBoolean()).IsFalse();
    }

    private static Task<JsonElement> ListAsync(EngineClient engine, CancellationToken cancellationToken)
    {
        return engine.CallAsync("agent/listKeys", null, cancellationToken);
    }

    private static string TextOf(JsonElement key)
    {
        return $"{key.GetProperty("fingerprint").GetString()} {key.GetProperty("type").GetString()} {key.GetProperty("comment").GetString()}";
    }
}
