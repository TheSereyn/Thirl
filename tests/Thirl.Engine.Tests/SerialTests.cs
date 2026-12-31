using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

/// <summary>Serial sessions through the messages of the engine, with a pseudo-terminal in place of the port.</summary>
[RequiresPseudoTerminal]
public sealed class SerialTests
{
    [Test]
    public async Task Open_IsConnectedAtOnce_OverALocalLink(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();

        var session = await OpenAsync(engine, device.Port, cancellationToken);
        var connected = await engine.WaitForAsync(session, "connected", cancellationToken);

        await Assert.That(connected.GetProperty("protection").GetProperty("kind").GetString()).IsEqualTo("localSerial");
        await Assert.That(connected.GetProperty("canBreak").GetBoolean()).IsTrue();

        // A pseudo-terminal has no control lines. It can be used all the same, but there is nothing to switch.
        await Assert.That(connected.GetProperty("controlLines").ValueKind).IsEqualTo(JsonValueKind.Null);
        await Assert.That(await engine.RefusalAsync("session/setControlLine", new { sessionId = session, line = "dtr", isOn = false }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
    }

    [Test]
    public async Task EveryByte_ArrivesUnchanged_InBothDirections(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        byte[] every = [.. Enumerable.Range(0, 256).Select(value => (byte)value)];

        await engine.CallAsync("session/write", new { sessionId = session, data = every }, cancellationToken);
        await Assert.That(await device.ReadAsync(256, cancellationToken)).IsEquivalentTo(every);

        await device.SendAsync(every, cancellationToken);
        var output = new List<byte>();
        while (output.Count < every.Length)
        {
            output.AddRange((await engine.CallAsync("session/readOutput", new { sessionId = session }, cancellationToken)).GetProperty("data").GetBytesFromBase64());
        }

        await Assert.That(output).IsEquivalentTo(every);
    }

    [Test]
    [Arguments(300, 5, "even", 2, "xonXoff")]
    [Arguments(115200, 7, "odd", 1, "rtsCts")]
    [Arguments(250001, 8, "none", 1, "none")]
    public async Task Open_TakesEverySetting(int baudRate, int dataBits, string parity, int stopBits, string flowControl, CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();

        var session = await OpenAsync(engine, device.Port, cancellationToken, new { baudRate, dataBits, parity, stopBits, flowControl, dtr = false, rts = false, pasteWaitMilliseconds = 0 });

        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    [Arguments(0, 8, 1)]
    [Arguments(-9600, 8, 1)]
    [Arguments(9600, 4, 1)]
    [Arguments(9600, 9, 1)]
    [Arguments(9600, 8, 0)]
    [Arguments(9600, 8, 3)]
    public async Task Open_WithSettingsThatCannotBeRight_IsRefused(int baudRate, int dataBits, int stopBits, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var line = new { baudRate, dataBits, parity = "none", stopBits, flowControl = "none", dtr = true, rts = true, pasteWaitMilliseconds = 50 };

        var code = await engine.RefusalAsync("session/open", new { kind = "serial", address = "/dev/ttyUSB0", columns = 80, rows = 24, line }, cancellationToken);

        await Assert.That(code).IsEqualTo((int)StreamJsonRpc.Protocol.JsonRpcErrorCode.InvalidParams);
    }

    [Test]
    [Arguments("")]
    [Arguments("  ")]
    [Arguments("/dev/tty\0USB0")]
    [Arguments("/dev/tty\nUSB0")]
    public async Task Open_WithANameThatCannotBeRight_IsRefused(string address, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var code = await engine.RefusalAsync("session/open", new { kind = "serial", address, columns = 80, rows = 24, line = DefaultLine }, cancellationToken);

        await Assert.That(code).IsEqualTo(ErrorCodes.InvalidSerialPort);
    }

    [Test]
    public async Task Open_WithoutSettings_IsRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var code = await engine.RefusalAsync("session/open", new { kind = "serial", address = "/dev/ttyUSB0", columns = 80, rows = 24 }, cancellationToken);

        await Assert.That(code).IsEqualTo((int)StreamJsonRpc.Protocol.JsonRpcErrorCode.InvalidParams);
    }

    [Test]
    [Arguments("/dev/ttyNOPE", "portNotFound", DisplayName = "A port that is not there")]
    [Arguments("ttyNOPE", "portNotFound", DisplayName = "A port without its folder")]
    [Arguments("/dev/null", "portNotFound", DisplayName = "A device that is no serial port")]
    [Arguments("/etc/hostname", "noPermission", DisplayName = "A file that the user may not write")]
    public async Task Open_WhenItCannot_SaysWhy(string port, string expected, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var session = await OpenAsync(engine, port, cancellationToken);

        await Assert.That((await engine.WaitForAsync(session, "ended", cancellationToken)).GetProperty("reason").GetString()).IsEqualTo(expected);
    }

    [Test]
    public async Task Open_OfAPortWithASession_SaysThatItIsInUse_AndLeavesThatSessionAlone(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var first = await ConnectAsync(engine, device.Port, cancellationToken);

        var second = await OpenAsync(engine, device.Port, cancellationToken);

        await Assert.That((await engine.WaitForAsync(second, "ended", cancellationToken)).GetProperty("reason").GetString()).IsEqualTo("portInUse");
        await device.SendAsync("still here"u8.ToArray(), cancellationToken);
        await engine.ReadUntilAsync(first, "still here", cancellationToken);

        // The port is free as soon as the session has gone.
        await engine.CallAsync("session/close", new { sessionId = first }, cancellationToken);
        await ConnectAsync(engine, device.Port, cancellationToken);
    }

    [Test]
    public async Task Unplugged_EndsTheSessionAfterItsOutput_AndNeverRetries(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        await device.SendAsync("last words"u8.ToArray(), cancellationToken);
        await engine.ReadUntilAsync(session, "last words", cancellationToken);

        device.Unplug();

        await Assert.That((await engine.WaitForAsync(session, "ended", cancellationToken)).GetProperty("reason").GetString()).IsEqualTo("deviceRemoved");
        await Assert.That(string.Join(", ", engine.StatesOf(session))).IsEqualTo("connecting, connected, ended");
        await engine.ReadToEndAsync(session, cancellationToken);
    }

    [Test]
    public async Task Unplugged_WhileMuchIsSent_EndsThatToo(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);

        // The device does not read, so most of it waits.
        var writing = engine.RefusalAsync("session/write", new { sessionId = session, data = new byte[512 * 1024] }, cancellationToken);
        var next = engine.RefusalAsync("session/write", new { sessionId = session, data = new byte[10] }, cancellationToken);
        await Task.Delay(200, cancellationToken);
        await Assert.That(writing.IsCompleted).IsFalse();
        // As the servers of other tests, which must not keep the device plugged in.
        using var other = Process.Start("sleep", "60");
        try
        {
            device.Unplug();

            await Assert.That(await writing.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
            await Assert.That(await next.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
            await engine.WaitForAsync(session, "ended", cancellationToken);
        }
        finally
        {
            other.Kill();
        }
    }

    [Test]
    public async Task Close_WhileADeviceTakesNothing_IsImmediate(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        var writing = engine.RefusalAsync("session/write", new { sessionId = session, data = new byte[512 * 1024] }, cancellationToken);
        await Task.Delay(200, cancellationToken);

        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);

        await writing.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
    }

    [Test]
    public async Task Break_IsSent_AndTheSessionGoesOn(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);

        // A pseudo-terminal takes a break and shows nothing of it.
        await engine.CallAsync("session/sendBreak", new { sessionId = session }, cancellationToken);
        await engine.WriteAsync(session, "after", cancellationToken);

        await Assert.That(await device.ReadAsync(5, cancellationToken)).IsEquivalentTo("after"u8.ToArray());
    }

    [Test]
    public async Task Paste_ArrivesWhole_BeforeWhatIsTypedMeanwhile(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        var text = string.Concat(Enumerable.Range(0, 10).Select(line => $"interface {line}\r"));

        var start = Stopwatch.GetTimestamp();
        var paste = PasteAsync(engine, session, text, cancellationToken);
        var typing = engine.WriteAsync(session, "typed", cancellationToken);

        await Assert.That(Encoding.UTF8.GetString(await device.ReadAsync(text.Length + 5, cancellationToken))).IsEqualTo(text + "typed");
        await Assert.That(Stopwatch.GetElapsedTime(start)).IsGreaterThanOrEqualTo(TimeSpan.FromMilliseconds(490));
        await Task.WhenAll(paste, typing);
        await engine.WaitForPasteAsync(session, progress => progress.ValueKind == JsonValueKind.Null, cancellationToken);
        var told = engine.PastesOf(session)[0];
        await Assert.That(told.GetProperty("lines").GetInt32()).IsEqualTo(10);
        await Assert.That(told.GetProperty("sent").GetInt32()).IsBetween(1, 10);
    }

    [Test]
    public async Task Paste_IntoADeviceThatTakesNothing_IsStopped_AndWhatIsTypedNextArrives(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        var paste = PasteAsync(engine, session, new string('x', 512 * 1024) + "\rlast\r", cancellationToken);
        await engine.WaitForPasteAsync(session, progress => progress.ValueKind == JsonValueKind.Object, cancellationToken);

        await engine.CallAsync("session/stopPaste", new { sessionId = session }, cancellationToken);

        await paste.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
        var typing = engine.WriteAsync(session, "typed", cancellationToken);
        var received = "";
        while (!received.EndsWith("typed", StringComparison.Ordinal))
        {
            received += Encoding.UTF8.GetString(await device.ReadAsync(1, cancellationToken));
        }

        await typing;
        await Assert.That(received).DoesNotContain("last");
    }

    [Test]
    public async Task Paste_WhenThePortGoesHalfway_Ends(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        Task paste = PasteAsync(engine, session, string.Concat(Enumerable.Repeat("line\r", 200)), cancellationToken);
        await engine.WaitForPasteAsync(session, progress => progress.ValueKind == JsonValueKind.Object, cancellationToken);

        device.Unplug();

        await engine.WaitForPasteAsync(session, progress => progress.ValueKind == JsonValueKind.Null, cancellationToken);
        await Assert.That((await engine.WaitForAsync(session, "ended", cancellationToken)).GetProperty("reason").GetString()).IsEqualTo("deviceRemoved");

        // Refused when the port went during a line, and stopped when it went during a wait.
        await paste.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
        await Assert.That(paste.IsCompleted).IsTrue();
    }

    [Test]
    public async Task Close_DuringAPaste_IsImmediate(CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        var paste = PasteAsync(engine, session, new string('x', 512 * 1024) + "\r", cancellationToken);
        await engine.WaitForPasteAsync(session, progress => progress.ValueKind == JsonValueKind.Object, cancellationToken);

        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);

        await paste.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
    }

    [Test]
    [Arguments(-1)]
    [Arguments(1001)]
    public async Task PasteWait_OutOfRange_IsRefused(int milliseconds, CancellationToken cancellationToken)
    {
        using var device = new TestDevice();
        await using var engine = new EngineClient();
        var session = await ConnectAsync(engine, device.Port, cancellationToken);
        var line = new { baudRate = 9600, dataBits = 8, parity = "none", stopBits = 1, flowControl = "none", dtr = true, rts = true, pasteWaitMilliseconds = milliseconds };

        var changed = await engine.RefusalAsync("session/setPasteWait", new { sessionId = session, milliseconds }, cancellationToken);
        var opened = await engine.RefusalAsync("session/open", new { kind = "serial", address = "/dev/ttyUSB0", columns = 80, rows = 24, line }, cancellationToken);

        await Assert.That(changed).IsEqualTo((int)StreamJsonRpc.Protocol.JsonRpcErrorCode.InvalidParams);
        await Assert.That(opened).IsEqualTo((int)StreamJsonRpc.Protocol.JsonRpcErrorCode.InvalidParams);
        await engine.CallAsync("session/setPasteWait", new { sessionId = session, milliseconds = 1000 }, cancellationToken);
    }

    [Test]
    public async Task ListPorts_GivesNamesThatCanBeOpened(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var answer = await engine.CallAsync("serial/listPorts", null, cancellationToken);

        // There can be none, as in a container.
        foreach (var port in answer.GetProperty("ports").EnumerateArray())
        {
            await Assert.That(port.GetString() ?? "").StartsWith("/dev/");
        }
    }

    private static Task<JsonElement> PasteAsync(EngineClient engine, string session, string text, CancellationToken cancellationToken)
    {
        return engine.CallAsync("session/paste", new { sessionId = session, data = Encoding.UTF8.GetBytes(text) }, cancellationToken);
    }

    private static object DefaultLine { get; } = new { baudRate = 9600, dataBits = 8, parity = "none", stopBits = 1, flowControl = "none", dtr = true, rts = true, pasteWaitMilliseconds = 50 };

    private static async Task<string> OpenAsync(EngineClient engine, string port, CancellationToken cancellationToken, object? line = null)
    {
        var answer = await engine.CallAsync("session/open", new { kind = "serial", address = port, columns = 80, rows = 24, line = line ?? DefaultLine }, cancellationToken);
        return answer.GetProperty("sessionId").GetString() ?? "";
    }

    private static async Task<string> ConnectAsync(EngineClient engine, string port, CancellationToken cancellationToken)
    {
        var session = await OpenAsync(engine, port, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
        return session;
    }
}
