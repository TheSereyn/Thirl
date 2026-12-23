using System.Net;
using System.Net.Sockets;
using System.Text;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

/// <summary>Telnet sessions through the messages of the engine, with a scripted host.</summary>
public sealed class TelnetTests
{
    private static readonly string[] _anyAnswers = ["x"];
    private const byte Iac = 255;
    private const byte Will = 251;
    private const byte Do = 253;
    private const byte Dont = 254;
    private const byte Sb = 250;
    private const byte Se = 240;

    [Test]
    public async Task Open_IsConnectedAtOnce_AndSaysThatNothingProtectsIt(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();

        var session = await engine.OpenAsync(server.Address, cancellationToken, kind: "telnet");
        using var host = await server.AcceptAsync(cancellationToken);
        var connected = await engine.WaitForAsync(session, "connected", cancellationToken);

        await Assert.That(connected.GetProperty("protection").GetProperty("kind").GetString()).IsEqualTo("notEncrypted");
        await Assert.That(connected.GetProperty("canBreak").GetBoolean()).IsTrue();
        await Assert.That(string.Join(", ", engine.StatesOf(session))).IsEqualTo("connecting, connected");
    }

    [Test]
    public async Task Host_ThatDoesNotNegotiate_GetsLines_AndTheUserSeesThem(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;

        await host.SendAsync("name? ", cancellationToken);
        await engine.ReadUntilAsync(session, "name? ", cancellationToken);
        await engine.WriteAsync(session, "ada\r", cancellationToken);

        // Without a word of Telnet before it, because this can be any service that takes lines.
        await host.ExpectAsync("ada\r\n", cancellationToken);
        await host.SendAsync("hello ada\r\n", cancellationToken);
        await Assert.That(await engine.ReadUntilAsync(session, "hello ada\r\n", cancellationToken)).IsEqualTo("ada\r\nhello ada\r\n");
    }

    [Test]
    public async Task Host_ThatEchoes_IsTheOnlyOneThatDoes(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;

        await host.SendAsync(new byte[] { Iac, Will, 1, Iac, Will, 3 }, cancellationToken);
        await host.ExpectAsync(new byte[] { Iac, Do, 1, Iac, Do, 3 }, cancellationToken);
        await engine.WriteAsync(session, "secret\r", cancellationToken);
        await host.ExpectAsync("secret\r\0", cancellationToken);
        await host.SendAsync("ok", cancellationToken);

        // A host does not echo a password, and then nobody shows it.
        await Assert.That(await engine.ReadUntilAsync(session, "ok", cancellationToken)).IsEqualTo("ok");
    }

    [Test]
    public async Task Host_LearnsTheTypeAndEverySizeOfTheTerminal(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var session = await engine.OpenAsync(server.Address, cancellationToken, columns: 132, rows: 43, kind: "telnet");
        using var host = await server.AcceptAsync(cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);

        await host.SendAsync(new byte[] { Iac, Do, 24, Iac, Sb, 24, 1, Iac, Se }, cancellationToken);
        await host.ExpectAsync((byte[])[Iac, Will, 24, Iac, Sb, 24, 0, .. "xterm-256color"u8, Iac, Se], cancellationToken);
        await host.SendAsync(new byte[] { Iac, Do, 31 }, cancellationToken);
        await host.ExpectAsync(new byte[] { Iac, Will, 31, Iac, Sb, 31, 0, 132, 0, 43, Iac, Se }, cancellationToken);
        await engine.CallAsync("session/resize", new { sessionId = session, columns = 255, rows = 50 }, cancellationToken);
        await host.ExpectAsync(new byte[] { Iac, Sb, 31, 0, 255, 255, 0, 50, Iac, Se }, cancellationToken);

        // From here on the host does not want to know it.
        await host.SendAsync(new byte[] { Iac, Dont, 31 }, cancellationToken);
        await host.ExpectAsync(new byte[] { Iac, 252, 31 }, cancellationToken);
        await engine.CallAsync("session/resize", new { sessionId = session, columns = 80, rows = 24 }, cancellationToken);
        await engine.WriteAsync(session, "x", cancellationToken);
        await host.ExpectAsync("x", cancellationToken);
    }

    [Test]
    public async Task EveryByte_ArrivesUnchanged_InBothDirections(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;
        await host.SendAsync(new byte[] { Iac, Will, 1, Iac, Will, 0, Iac, Do, 0 }, cancellationToken);
        await host.ExpectAsync(new byte[] { Iac, Do, 1, Iac, Do, 0, Iac, Will, 0 }, cancellationToken);
        byte[] every = [.. Enumerable.Range(0, 256).Select(value => (byte)value)];
        byte[] sent = [.. every, Iac];

        await engine.CallAsync("session/write", new { sessionId = session, data = every }, cancellationToken);
        await host.ExpectAsync(sent, cancellationToken);

        // In pieces, so that the doubled byte is split.
        await host.SendAsync(sent.AsMemory(0, 256), cancellationToken);
        var first = await engine.CallAsync("session/readOutput", new { sessionId = session }, cancellationToken);
        await host.SendAsync(sent.AsMemory(256), cancellationToken);
        var second = await engine.CallAsync("session/readOutput", new { sessionId = session }, cancellationToken);
        byte[] received = [.. first.GetProperty("data").GetBytesFromBase64(), .. second.GetProperty("data").GetBytesFromBase64()];
        await Assert.That(Convert.ToHexString(received)).IsEqualTo(Convert.ToHexString(every));
    }

    [Test]
    public async Task UrgentMark_TakesNothingOutOfTheText(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;

        await host.SendAsync(new byte[] { (byte)'a', Iac }, cancellationToken);
        await host.SendUrgentAsync(242, cancellationToken);
        await host.SendAsync("bcd", cancellationToken);

        await Assert.That(await engine.ReadUntilAsync(session, "d", cancellationToken)).IsEqualTo("abcd");
    }

    [Test]
    public async Task Paste_ToAHostThatEchoesBeforeItReadsOn_ArrivesWhole(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;
        await host.SendAsync(new byte[] { Iac, Will, 1 }, cancellationToken);
        await host.ExpectAsync(new byte[] { Iac, Do, 1 }, cancellationToken);
        const int Size = 1024 * 1024;
        var paste = engine.WriteAsync(session, new string('p', Size), cancellationToken);
        var reading = Task.Run(() => engine.ReadUntilAsync(session, "end", cancellationToken), cancellationToken);

        // It negotiates in the middle, and then sends more than the system can hold before it reads.
        await host.SendAsync(new byte[] { Iac, Do, 24 }, cancellationToken);
        await host.SendAsync(new string('e', 32 * 1024 * 1024) + "end", cancellationToken).WaitAsync(TimeSpan.FromSeconds(20), cancellationToken);

        var got = await host.ReadAsync(Size + 3, cancellationToken);
        await paste;
        await reading;
        await Assert.That(got.Count(value => value == 'p')).IsEqualTo(Size);
    }

    [Test]
    public async Task Close_RightAfterAQuestion_IsStillANormalEnd(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);

        await host.SendAsync(new byte[] { Iac, Do, 24, (byte)'b', (byte)'y', (byte)'e' }, cancellationToken);

        // The answer reaches a host that has gone. On a network that takes a moment. Here it could be there
        // before Thirl even sees that the host hung up.
        await host.HangUpAsync(TimeSpan.FromMilliseconds(50), cancellationToken);

        await engine.WaitForAsync(session, "ended", cancellationToken);
        await engine.ReadUntilAsync(session, "bye", cancellationToken);
    }

    [Test]
    public async Task Break_IsSent_InOrder(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;

        await engine.WriteAsync(session, "a", cancellationToken);
        await engine.CallAsync("session/sendBreak", new { sessionId = session }, cancellationToken);
        await engine.WriteAsync(session, "b", cancellationToken);

        await host.ExpectAsync(new byte[] { (byte)'a', Iac, 243, (byte)'b' }, cancellationToken);
    }

    [Test]
    public async Task HostKeyAndSignIn_BelongToSshAlone(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;

        await Assert.That(await engine.RefusalAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
        await Assert.That(await engine.RefusalAsync("session/answerPassword", new { sessionId = session, password = "x" }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
        await Assert.That(await engine.RefusalAsync("session/answerQuestions", new { sessionId = session, answers = _anyAnswers }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
    }

    [Test]
    public async Task Close_ByTheHost_EndsTheSession(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);

        await host.SendAsync("bye", cancellationToken);
        host.Close();

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("closedByHost");
        await Assert.That(engine.StatesOf(session)).DoesNotContain("waitingToReconnect");
        await engine.ReadUntilAsync(session, "bye", cancellationToken);
        await Assert.That(await engine.RefusalAsync("session/sendBreak", new { sessionId = session }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
    }

    [Test]
    public async Task LostConnection_ComesBack_BelowTheOldOutput(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        await host.SendAsync(new byte[] { Iac, Will, 1, (byte)'1' }, cancellationToken);
        await engine.ReadUntilAsync(session, "1", cancellationToken);

        host.Break();
        var waiting = await engine.WaitForAsync(session, "waitingToReconnect", cancellationToken);
        await Assert.That(waiting.GetProperty("reason").GetString()).IsEqualTo("connectionLost");
        await engine.ReadToEndAsync(session, cancellationToken);
        await engine.CallAsync("session/reconnectNow", new { sessionId = session }, cancellationToken);
        using var again = await server.AcceptAsync(cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken, times: 2);

        // Nothing of the old agreement holds, so Thirl shows what the user types.
        await engine.WriteAsync(session, "2", cancellationToken);
        await engine.ReadUntilAsync(session, "2", cancellationToken);
        await again.ExpectAsync("2", cancellationToken);
    }

    [Test]
    public async Task Refused_IsReported_AndNotTriedAgain(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        int port;
        using (var free = new TcpListener(IPAddress.Loopback, 0))
        {
            free.Start();
            port = ((IPEndPoint)free.LocalEndpoint).Port;
        }

        var session = await engine.OpenAsync($"127.0.0.1:{port}", cancellationToken, kind: "telnet");

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("refused");
        await Assert.That(string.Join(", ", engine.StatesOf(session))).IsEqualTo("connecting, ended");
    }

    [Test]
    [Arguments("deploy@web-01", ErrorCodes.UnexpectedUsername)]
    [Arguments("web 01", ErrorCodes.InvalidHost)]
    [Arguments("", ErrorCodes.InvalidHost)]
    [Arguments("telnet://web-01", ErrorCodes.InvalidHost)]
    [Arguments("web-01:0", ErrorCodes.InvalidPort)]
    public async Task Address_ThatCannotBeRight_IsRefused(string address, int code, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        await Assert.That(await engine.RefusalAsync("session/open", new { kind = "telnet", address, columns = 80, rows = 24 }, cancellationToken)).IsEqualTo(code);
    }

    [Test]
    public async Task EndlessNegotiation_HoldsUpOnlyThatHost(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (hostile, bad) = await ConnectAsync(engine, server, cancellationToken);
        using var first = bad;
        var (working, good) = await ConnectAsync(engine, server, cancellationToken);
        using var second = good;
        byte[] onAndOff = [Iac, Do, 24, Iac, Sb, 24, 1, Iac, Se, Iac, Dont, 24];
        ReadOnlyMemory<byte> packet = Enumerable.Repeat(onAndOff, 4096).SelectMany(bytes => bytes).ToArray();
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);

        // The host never reads the answers. So the engine has to stop reading from it, or it would have to keep them all.
        var sent = 0L;
        var flood = Task.Run(async () =>
        {
            while (true)
            {
                await bad.SendAsync(packet, stop.Token);
                Interlocked.Add(ref sent, packet.Length);
            }
        }, cancellationToken);
        long last;
        do
        {
            last = Interlocked.Read(ref sent);
            await Task.Delay(500, cancellationToken);
        }
        while (Interlocked.Read(ref sent) != last);

        // What the buffers of the system hold on both sides.
        await Assert.That(last).IsLessThan(32 * 1024 * 1024);

        await good.SendAsync("still here", cancellationToken);
        await engine.ReadUntilAsync(working, "still here", cancellationToken);

        // Its session ends at once when the user wants that.
        await engine.CallAsync("session/close", new { sessionId = hostile }, cancellationToken).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
        await stop.CancelAsync();
        await Assert.That(() => flood).Throws<Exception>();
    }

    [Test]
    public async Task Flood_WaitsUntilItsOutputIsRead(CancellationToken cancellationToken)
    {
        using var server = new TelnetServer();
        await using var engine = new EngineClient();
        var (session, host) = await ConnectAsync(engine, server, cancellationToken);
        using var _ = host;
        const int Pieces = 512;
        var piece = Encoding.ASCII.GetBytes(string.Concat(Enumerable.Repeat("0123456789abcd\r\n", 4096)));

        // In pieces, because Windows takes a single one at once, whatever its size.
        var flood = Task.Run(
            async () =>
            {
                for (var piecesSent = 0; piecesSent < Pieces; piecesSent++)
                {
                    await host.SendAsync(piece, cancellationToken);
                }

                await host.SendAsync("end", cancellationToken);
            },
            cancellationToken);

        await Task.Delay(500, cancellationToken);
        await Assert.That(flood.IsCompleted).IsFalse();
        var output = await engine.ReadUntilAsync(session, "end", cancellationToken);

        await flood;
        await Assert.That(output.Length).IsEqualTo((Pieces * piece.Length) + 3);
    }

    private static async Task<(string Session, TelnetConnection Host)> ConnectAsync(EngineClient engine, TelnetServer server, CancellationToken cancellationToken)
    {
        var session = await engine.OpenAsync(server.Address, cancellationToken, kind: "telnet");
        var host = await server.AcceptAsync(cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
        return (session, host);
    }
}
