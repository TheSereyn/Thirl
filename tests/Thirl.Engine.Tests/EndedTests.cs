namespace Thirl.Engine.Tests;

/// <summary>Every way in which the connection of a session with a shell can drop has a reason of its own, and Thirl connects again.</summary>
[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class EndedTests(OpenSshServer server)
{
    private static readonly TimeSpan _shortBeat = TimeSpan.FromSeconds(1);

    [Test]
    public async Task Connection_WhenTheHostClosesIt_SaysSo(CancellationToken cancellationToken)
    {
        await using var stopping = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(stopping, cancellationToken);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        await stopping.DisposeAsync();

        await Assert.That(await DropOfAsync(engine, session, cancellationToken)).IsEqualTo("closedByHost");
    }

    [Test]
    public async Task Connection_CutWithoutWarning_IsLost(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);

        relay.Break();

        await Assert.That(await DropOfAsync(engine, session, cancellationToken)).IsEqualTo("connectionLost");
    }

    [Test]
    public async Task Host_ThatSilentlyDisappears_IsNoticedWhileNothingHappens(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient(heartBeat: _shortBeat);
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        relay.FallSilent();

        await Assert.That(await DropOfAsync(engine, session, cancellationToken)).IsEqualTo("connectionLost");
    }

    [Test]
    public async Task Host_ThatDisappearsDuringALargePaste_IsNoticedAndLetGo(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient(heartBeat: _shortBeat);
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);
        await engine.WriteAsync(session, "stty raw; cat >/dev/null\n", cancellationToken);
        await Task.Delay(500, cancellationToken);

        relay.Freeze();
        // More than the network's buffers hold. Not awaited, because it gets stuck.
        for (var part = 0; part < 16; part++)
        {
            _ = engine.WriteAsync(session, new string('x', 1024 * 1024), cancellationToken);
        }

        await Assert.That(await DropOfAsync(engine, session, cancellationToken)).IsEqualTo("connectionLost");
        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
    }

    [Test]
    public async Task Host_ThatHasNothingToSay_StaysConnected(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(heartBeat: _shortBeat);
        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        await Task.Delay(_shortBeat * 5, cancellationToken);
        await engine.WriteAsync(session, "echo $((6 * 7))\n", cancellationToken);

        await engine.ReadUntilAsync(session, "42", cancellationToken);
    }

    [Test]
    public async Task Host_ThatHasToWaitForUs_StaysConnected(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(heartBeat: _shortBeat);
        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        // More than all the buffers on the way hold, while nobody reads it.
        await engine.WriteAsync(session, "head -c 60000000 /dev/zero | tr '\\0' x; echo; echo $((6 * 7))\n", cancellationToken);
        await Task.Delay(_shortBeat * 5, cancellationToken);

        await engine.ReadUntilAsync(session, "\n42", cancellationToken);
    }

    [Test]
    public async Task Session_ThatDropped_SignsInAgain_WithoutShowingThePassword(CancellationToken cancellationToken)
    {
        using (var key = new KeyGuard().TryCreate())
        {
            Skip.When(key is null, "This computer cannot protect a password.");
        }

        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        relay.Break();

        await engine.WaitForAsync(session, "connected", cancellationToken, times: 2);
        await engine.ReadToEndAsync(session, cancellationToken);
        await engine.WriteAsync(session, "echo $((6 * 7))\n", cancellationToken);
        await engine.ReadUntilAsync(session, "42", cancellationToken);
        await Assert.That(engine.StatesOf(session).Count(state => state == "awaitingPassword")).IsEqualTo(1);
        await Assert.That(engine.ChangesOf(session)).DoesNotContain(server.Password);
    }

    [Test]
    public async Task Open_InPlaceOfAClosedSession_NeverUsesItsPassword(CancellationToken cancellationToken)
    {
        await using var other = new Relay(server.Port);
        await using var engine = new EngineClient();
        var earlier = await engine.ConnectAsync(server, cancellationToken);
        await engine.CallAsync("session/close", new { sessionId = earlier }, cancellationToken);

        string[] addresses = [$"someone-else@127.0.0.1:{server.Port}", $"{server.User}@127.0.0.1:{other.Port}"];
        foreach (var address in addresses)
        {
            var session = await engine.OpenAsync(address, cancellationToken);
            await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
            await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken);
            await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
        }

        await Assert.That(server.Log).DoesNotContain("Failed password");
    }

    [Test]
    public async Task Session_ThatDropped_WhenTheSettingsCannotBeRead_AsksTheUser(CancellationToken cancellationToken)
    {
        var dataFolder = Directory.CreateTempSubdirectory("thirl-");
        try
        {
            // Perhaps the user had switched it off.
            await File.WriteAllTextAsync(Path.Combine(dataFolder.FullName, "settings.json"), "{ damaged", cancellationToken);
            await using var relay = new Relay(server.Port);
            await using var engine = new EngineClient(dataFolder.FullName);
            var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);

            relay.Break();

            await engine.WaitForAsync(session, "awaitingPassword", cancellationToken, times: 2);
        }
        finally
        {
            dataFolder.Delete(recursive: true);
        }
    }

    [Test]
    public async Task Session_ThatDropped_WithoutAKeptPassword_AsksTheUser(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        await engine.CallAsync("settings/change", new { keepPasswords = false }, cancellationToken);
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        relay.Break();

        var waiting = await engine.WaitForAsync(session, "waitingToReconnect", cancellationToken);
        await Assert.That(waiting.GetProperty("attempt").GetInt32()).IsEqualTo(1);
        await Assert.That(waiting.GetProperty("delayMilliseconds").GetInt32()).IsBetween(1000, 1100);
        await engine.CallAsync("session/reconnectNow", new { sessionId = session }, cancellationToken);
        // Nothing asks about the key again.
        await engine.WaitForAsync(session, "awaitingPassword", cancellationToken, times: 2);
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken, times: 2);
        await engine.ReadToEndAsync(session, cancellationToken);
        await engine.WriteAsync(session, "echo $((6 * 7))\n", cancellationToken);
        await engine.ReadUntilAsync(session, "42", cancellationToken);
        await Assert.That(engine.StatesOf(session).Count(state => state == "awaitingHostKey")).IsEqualTo(1);
    }

    [Test]
    public async Task Session_ThatDropped_EndsWhenTheUserStopsTheRetries(CancellationToken cancellationToken)
    {
        const int WrongState = 1003;
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);
        await Assert.That(await engine.RefusalAsync("session/reconnectNow", new { sessionId = session }, cancellationToken)).IsEqualTo(WrongState);
        await Assert.That(await engine.RefusalAsync("session/stopRetrying", new { sessionId = session }, cancellationToken)).IsEqualTo(WrongState);
        relay.Break();
        await engine.WaitForAsync(session, "waitingToReconnect", cancellationToken);

        await engine.CallAsync("session/stopRetrying", new { sessionId = session }, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("connectionLost");
    }

    private static async Task<string?> DropOfAsync(EngineClient engine, string session, CancellationToken cancellationToken)
    {
        var dropped = await engine.WaitForAsync(session, "waitingToReconnect", cancellationToken);
        return dropped.GetProperty("reason").GetString();
    }
}
