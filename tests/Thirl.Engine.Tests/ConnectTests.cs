using System.Diagnostics;
using System.Text;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class ConnectTests(OpenSshServer server)
{
    [Test]
    public async Task Open_WithTheRightPassword_GivesAWorkingShell(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.WriteAsync(session, "echo $((6 * 7))-$USER\r", cancellationToken);

        await engine.ReadUntilAsync(session, $"42-{server.User}\r\n", cancellationToken);
    }

    [Test]
    public async Task Open_WhenConnected_NamesAPostQuantumKeyExchange(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(server, cancellationToken);

        var connected = await engine.WaitForAsync(session, "connected", cancellationToken);
        var keyExchange = connected.GetProperty("protection").GetProperty("keyExchange");
        await Assert.That(keyExchange.GetProperty("name").GetString()).IsEqualTo("mlkem768x25519-sha256");
        await Assert.That(keyExchange.GetProperty("isPostQuantum").GetBoolean()).IsTrue();
    }

    [Test]
    public async Task Open_WhenTheHostHasNoPostQuantumKeyExchange_NamesAClassicalOne(CancellationToken cancellationToken)
    {
        await using var older = await OpenSshServer.StartAsync("--option", "KexAlgorithms curve25519-sha256");
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(older, cancellationToken);

        var keyExchange = (await engine.WaitForAsync(session, "connected", cancellationToken)).GetProperty("protection").GetProperty("keyExchange");
        await Assert.That(keyExchange.GetProperty("name").GetString()).IsEqualTo("curve25519-sha256");
        await Assert.That(keyExchange.GetProperty("isPostQuantum").GetBoolean()).IsFalse();
    }

    [Test]
    public async Task Write_OfALargePasteToASlowProgram_ArrivesWhole(CancellationToken cancellationToken)
    {
        const int Parts = 8;
        const int PartSize = 1024 * 1024;
        var stepLimit = TimeSpan.FromSeconds(3);
        await using var engine = new EngineClient(stepLimit: stepLimit);
        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.ReadUntilAsync(session, "ready>", cancellationToken);
        // Reads nothing for longer than any step of connecting may take.
        await engine.WriteAsync(session, $"stty raw -echo; echo wai''ting; sleep {(stepLimit * 2).TotalSeconds}; head -c {Parts * PartSize} | wc -c\n", cancellationToken);
        await engine.ReadUntilAsync(session, "waiting", cancellationToken);

        for (var part = 0; part < Parts; part++)
        {
            await engine.WriteAsync(session, new string('x', PartSize), cancellationToken);
        }

        await engine.ReadUntilAsync(session, $"{Parts * PartSize}", cancellationToken);
    }

    [Test]
    public async Task Open_ShowsTheKeyThatOpenSshShows(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var session = await engine.OpenAsync(server.Address, cancellationToken);

        var key = (await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken)).GetProperty("hostKey");
        await Assert.That(key.GetProperty("type").GetString()).IsEqualTo("ssh-ed25519");
        await Assert.That(key.GetProperty("fingerprint").GetString()).IsEqualTo(await FingerprintAsync(server.Port, cancellationToken));
    }

    [Test]
    public async Task Open_WhenTheKeyIsNotAccepted_SendsNothingToSignIn(CancellationToken cancellationToken)
    {
        await using var fresh = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient();
        var session = await engine.OpenAsync(fresh.Address, cancellationToken);
        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);

        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "cancel" }, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("closedByUser");
        // Stopped first, so that the log is complete.
        await fresh.DisposeAsync();
        await Assert.That(fresh.Log).Contains("Renci.SshNet").And.DoesNotContain("userauth-request");
    }

    [Test]
    public async Task Open_WhenTheKeyChangesAfterItWasAccepted_SendsNothingToSignIn(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        string session;
        int port;
        await using (var first = await OpenSshServer.StartAsync())
        {
            port = first.Port;
            session = await engine.OpenAsync(first.Address, cancellationToken);
            await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        }

        await using var second = await OpenSshServer.StartAsync("--port", $"{port}");
        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("hostKeyChanged");
        await second.DisposeAsync();
        await Assert.That(second.Log).Contains("Renci.SshNet").And.DoesNotContain("userauth-request");
    }

    [Test]
    public async Task Resize_TellsTheHost_AtTheStartAndLater(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken, columns: 101, rows: 33);

        await engine.WriteAsync(session, "stty size\r", cancellationToken);
        await engine.ReadUntilAsync(session, "33 101\r\n", cancellationToken);
        await engine.CallAsync("session/resize", new { sessionId = session, columns = 77, rows = 21 }, cancellationToken);
        await engine.WriteAsync(session, "stty size\r", cancellationToken);

        await engine.ReadUntilAsync(session, "21 77\r\n", cancellationToken);
    }

    [Test]
    public async Task Resize_WhileSigningIn_ReachesTheShell(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.OpenToPasswordAsync(server, cancellationToken);

        await engine.CallAsync("session/resize", new { sessionId = session, columns = 90, rows = 40 }, cancellationToken);
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
        await engine.WriteAsync(session, "stty size\r", cancellationToken);

        await engine.ReadUntilAsync(session, "40 90\r\n", cancellationToken);
    }

    [Test]
    public async Task ReadOutput_WhenACharacterIsSplit_KeepsItsBytes(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken);

        // The two bytes of é, with a pause between them. The marker shows that they came apart.
        await engine.WriteAsync(session, "printf '<\\303'; sleep 0.3; printf '\\251>\\n'\r", cancellationToken);

        List<byte[]> batches = [];
        while (!Encoding.UTF8.GetString([.. batches.SelectMany(batch => batch)]).Contains("<é>", StringComparison.Ordinal))
        {
            var batch = await engine.CallAsync("session/readOutput", new { sessionId = session }, cancellationToken);
            batches.Add(batch.GetProperty("data").GetBytesFromBase64());
        }

        await Assert.That(batches.Any(batch => batch[^1] == 0xC3)).IsTrue();
    }

    [Test]
    public async Task Exit_EndsTheSession_AndKeepsTheOutput(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken);

        await engine.WriteAsync(session, "echo last-words; exit\r", cancellationToken);
        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);

        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("shellEnded");
        await engine.ReadUntilAsync(session, "last-words\r\n", cancellationToken);
    }

    [Test]
    public async Task Connected_WhenTheShellEndsAtOnce_EndsTheSession(CancellationToken cancellationToken)
    {
        await using var fresh = await OpenSshServer.StartAsync("--option", "ForceCommand /bin/true");
        await using var engine = new EngineClient();

        // Several times, because the end can come before or after the engine listens for it.
        for (var attempt = 0; attempt < 10; attempt++)
        {
            var session = await engine.OpenToPasswordAsync(fresh, cancellationToken);
            await engine.CallAsync("session/answerPassword", new { sessionId = session, password = fresh.Password }, cancellationToken);

            var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
            await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("shellEnded");
        }
    }

    [Test]
    [Arguments("awaitingHostKey")]
    [Arguments("awaitingPassword")]
    [Arguments("connected")]
    public async Task Close_AtAnyPoint_LeavesNoConnection(string state, CancellationToken cancellationToken)
    {
        await using var fresh = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient();
        var session = await engine.OpenAsync(fresh.Address, cancellationToken);
        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        if (state != "awaitingHostKey")
        {
            await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken);
            await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
        }

        if (state == "connected")
        {
            await engine.CallAsync("session/answerPassword", new { sessionId = session, password = fresh.Password }, cancellationToken);
            await engine.WaitForAsync(session, "connected", cancellationToken);
        }

        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken);

        await Assert.That(() => ConnectionsTo(fresh.Port)).Eventually(count => count.IsEqualTo(0), TimeSpan.FromSeconds(5));
        await Assert.That(await engine.RefusalAsync("session/close", new { sessionId = session }, cancellationToken)).IsEqualTo(1002);
    }

    /// <summary>The connections to a port, from the kernel's tables. State 01 is an open one.</summary>
    private static int ConnectionsTo(int port)
    {
        return File.ReadLines("/proc/net/tcp").Concat(File.ReadLines("/proc/net/tcp6"))
            .Select(line => line.Split(' ', StringSplitOptions.RemoveEmptyEntries))
            .Count(fields => fields[2].EndsWith($":{port:X4}", StringComparison.Ordinal) && fields[3] == "01");
    }

    private static async Task<string> FingerprintAsync(int port, CancellationToken cancellationToken)
    {
        using var shell = Process.Start(new ProcessStartInfo("bash", ["-c", $"ssh-keyscan -p {port} 127.0.0.1 2>/dev/null | ssh-keygen -lf -"])
        {
            RedirectStandardOutput = true,
        }) ?? throw new InvalidOperationException("ssh-keyscan did not start.");
        return (await shell.StandardOutput.ReadToEndAsync(cancellationToken)).Split(' ')[1];
    }

    [Test]
    public async Task SendBreak_OverSsh_IsRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var sessionId = await engine.ConnectAsync(server, cancellationToken);

        await Assert.That((await engine.WaitForAsync(sessionId, "connected", cancellationToken)).GetProperty("canBreak").GetBoolean()).IsFalse();
        await Assert.That(await engine.RefusalAsync("session/sendBreak", new { sessionId }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
    }
}
