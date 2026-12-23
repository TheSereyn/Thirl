namespace Thirl.Engine.Tests;

/// <summary>Every way in which the connection of a session with a shell can end has a reason of its own.</summary>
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

        await Assert.That(await EndOfAsync(engine, session, cancellationToken)).IsEqualTo("closedByHost");
    }

    [Test]
    public async Task Connection_CutWithoutWarning_IsLost(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);

        relay.Break();

        await Assert.That(await EndOfAsync(engine, session, cancellationToken)).IsEqualTo("connectionLost");
    }

    [Test]
    public async Task Host_ThatSilentlyDisappears_IsNoticedWhileNothingHappens(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient(heartBeat: _shortBeat);
        var session = await engine.ConnectAsync(server, cancellationToken, port: relay.Port);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);

        relay.FallSilent();

        await Assert.That(await EndOfAsync(engine, session, cancellationToken)).IsEqualTo("connectionLost");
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

        await Assert.That(await EndOfAsync(engine, session, cancellationToken)).IsEqualTo("connectionLost");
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

    private static async Task<string?> EndOfAsync(EngineClient engine, string session, CancellationToken cancellationToken)
    {
        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        return ended.GetProperty("reason").GetString();
    }
}
