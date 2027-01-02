using System.Buffers.Binary;
using System.Net;
using System.Net.Sockets;
using System.Text;

namespace Thirl.Engine.Tests;

public sealed class InvalidMessageTests
{
    private const int InvalidParams = -32602;
    private const int UnknownSession = 1002;
    private const int WrongState = 1003;

    [Test]
    [Arguments("deploy@", 1004)]
    [Arguments("deploy@web-01:65536", 1005)]
    [Arguments("@web-01", 1006)]
    [Arguments("web-01", 1007)]
    public async Task Open_WithAnAddressThatCannotBeUsed_SaysWhatIsWrong(string address, int expected, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var code = await engine.RefusalAsync("session/open", new { kind = "ssh", address, columns = 80, rows = 24 }, cancellationToken);

        await Assert.That(code).IsEqualTo(expected);
    }

    [Test]
    [Arguments(0, 24)]
    [Arguments(80, -1)]
    [Arguments(80, 1_000_000)]
    public async Task Open_WithASizeThatCannotBeRight_IsRefused(int columns, int rows, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var code = await engine.RefusalAsync("session/open", new { kind = "ssh", address = "deploy@web-01", columns, rows }, cancellationToken);

        await Assert.That(code).IsEqualTo(InvalidParams);
    }

    [Test]
    public async Task EveryCall_WithAnUnknownSession_IsRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        const string SessionId = "no-such-session";
        (string Method, object Request)[] calls =
        [
            ("session/answerHostKey", new { sessionId = SessionId, answer = "once" }),
            ("session/answerPassword", new { sessionId = SessionId, password = "x" }),
            ("session/answerQuestions", new { sessionId = SessionId, answers = new[] { "x" } }),
            ("session/write", new { sessionId = SessionId, data = "eA==" }),
            ("session/resize", new { sessionId = SessionId, columns = 80, rows = 24 }),
            ("session/sendBreak", new { sessionId = SessionId }),
            ("session/setControlLine", new { sessionId = SessionId, line = "dtr", isOn = true }),
            ("session/paste", new { sessionId = SessionId, data = "eA==" }),
            ("session/stopPaste", new { sessionId = SessionId }),
            ("session/setPasteWait", new { sessionId = SessionId, milliseconds = 50 }),
            ("session/readOutput", new { sessionId = SessionId }),
            ("session/close", new { sessionId = SessionId }),
        ];

        foreach (var (method, request) in calls)
        {
            await Assert.That(await engine.RefusalAsync(method, request, cancellationToken)).IsEqualTo(UnknownSession).Because(method);
        }
    }

    [Test]
    public async Task EveryCall_WithMissingOrWrongValues_IsRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        (string Method, object Request)[] calls =
        [
            ("session/open", new { kind = "ssh", address = "deploy@web-01" }),
            ("session/open", new { address = "deploy@web-01", columns = 80, rows = 24 }),
            ("session/open", new { kind = "rlogin", address = "deploy@web-01", columns = 80, rows = 24 }),
            ("session/open", new { kind = "telnet", address = "web-01", columns = 80, rows = 24, allowsOlderAlgorithms = true }),
            ("session/open", new { kind = "telnet", address = "web-01", columns = 80, rows = 24, keyFile = "/key" }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, keyFile = " " }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, keyFile = "/a\nb" }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, keyFile = "/key", passwordId = "a" }),
            ("session/open", new { kind = "telnet", address = "web-01", columns = 80, rows = 24, agent = new { } }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, agent = new { key = "" } }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, agent = new { key = "SHA256:abc" } }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, agent = new { key = "SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=" } }),
            ("session/open", new { kind = "ssh", address = "deploy@web-01", columns = 80, rows = 24, agent = new { }, keyFile = "/key" }),
            ("session/answerPassphrase", new { sessionId = "x" }),
            ("session/answerPassphrase", new { sessionId = "x", passphrase = new string('a', 4097) }),
            ("session/open", new { kind = 1, address = "web-01", columns = 80, rows = 24 }),
            ("session/sendBreak", new { }),
            ("session/setControlLine", new { sessionId = "x", line = "cts", isOn = true }),
            ("session/setControlLine", new { sessionId = "x", line = "dtr" }),
            ("session/paste", new { sessionId = "x", data = 1 }),
            ("session/setPasteWait", new { sessionId = "x" }),
            ("session/open", new { kind = "ssh", address = (string?)null, columns = 80, rows = 24 }),
            ("session/answerHostKey", new { sessionId = "x", answer = "yes" }),
            ("session/answerPassword", new { sessionId = "x" }),
            ("session/answerQuestions", new { sessionId = "x" }),
            ("session/answerQuestions", new { sessionId = "x", answers = new string?[] { null } }),
            ("session/answerQuestions", new { sessionId = "x", answers = new[] { new string('a', 4097) } }),
            ("session/write", new { sessionId = "x", data = "not base64!" }),
            ("session/readOutput", new { }),
            ("session/noSuchCall", new { }),
        ];

        foreach (var (method, request) in calls)
        {
            await Assert.That(await engine.RefusalAsync(method, request, cancellationToken)).IsLessThan(0).Because(method);
        }
    }

    [Test]
    public async Task Calls_BeforeTheHostHasAnswered_AreRefused(CancellationToken cancellationToken)
    {
        using var silent = new TcpListener(IPAddress.Loopback, 0);
        silent.Start();
        await using var engine = new EngineClient();
        var sessionId = await engine.OpenAsync($"deploy@127.0.0.1:{((IPEndPoint)silent.LocalEndpoint).Port}", cancellationToken);

        await Assert.That(await engine.RefusalAsync("session/answerHostKey", new { sessionId, answer = "once" }, cancellationToken)).IsEqualTo(WrongState);
        await Assert.That(await engine.RefusalAsync("session/answerPassword", new { sessionId, password = "x" }, cancellationToken)).IsEqualTo(WrongState);
        await Assert.That(await engine.RefusalAsync("session/answerQuestions", new { sessionId, answers = Array.Empty<string>() }, cancellationToken)).IsEqualTo(WrongState);
        await Assert.That(await engine.RefusalAsync("session/write", new { sessionId, data = "eA==" }, cancellationToken)).IsEqualTo(WrongState);
        await Assert.That(await engine.RefusalAsync("session/readOutput", new { sessionId }, cancellationToken)).IsEqualTo(WrongState);
    }

    [Test]
    public async Task Open_OffersPostQuantumFirst_AndNothingLegacy(CancellationToken cancellationToken)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        await using var engine = new EngineClient();
        await engine.OpenAsync($"deploy@127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}", cancellationToken);

        var offer = await ReadOfferAsync(listener, cancellationToken);

        await Assert.That(offer[0]).StartsWith("mlkem768x25519-sha256,sntrup761x25519-sha512,");
        await Assert.That(offer[1]).IsEqualTo("ssh-ed25519,ecdsa-sha2-nistp256,ecdsa-sha2-nistp384,ecdsa-sha2-nistp521,rsa-sha2-512,rsa-sha2-256");
        foreach (var legacy in (string[])["sha1", "ssh-rsa", "ssh-dss", "cbc", "arcfour", "md5", "group1-"])
        {
            await Assert.That(string.Join(' ', offer)).DoesNotContain(legacy);
        }
    }

    /// <summary>Plays a host up to the client's list of algorithms, the first message of RFC 4253, section 7.1.</summary>
    private static async Task<string[]> ReadOfferAsync(TcpListener listener, CancellationToken cancellationToken)
    {
        using var client = await listener.AcceptTcpClientAsync(cancellationToken);
        await using var stream = client.GetStream();
        await stream.WriteAsync("SSH-2.0-Test\r\n"u8.ToArray(), cancellationToken);
        while (stream.ReadByte() is not '\n')
        {
        }

        var header = new byte[5];
        await stream.ReadExactlyAsync(header, cancellationToken);
        var packet = new byte[BinaryPrimitives.ReadInt32BigEndian(header) - 1];
        await stream.ReadExactlyAsync(packet, cancellationToken);

        // One byte for the message number and 16 random ones, then ten lists of names.
        var position = 17;
        var lists = new string[10];
        for (var index = 0; index < lists.Length; index++)
        {
            var length = BinaryPrimitives.ReadInt32BigEndian(packet.AsSpan(position));
            lists[index] = Encoding.ASCII.GetString(packet, position + 4, length);
            position += 4 + length;
        }

        return lists;
    }
}
