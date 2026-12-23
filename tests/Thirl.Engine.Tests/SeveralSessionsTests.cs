using System.Diagnostics;
using System.Text;
using System.Text.RegularExpressions;

namespace Thirl.Engine.Tests;

/// <summary>Sessions share one engine and one message connection, and notice nothing of each other.</summary>
[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed partial class SeveralSessionsTests(OpenSshServer server)
{
    [Test]
    public async Task Flood_InOneSession_DoesNotMixWithOthersOrHoldThemUp(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var flooding = await engine.ConnectAsync(server, cancellationToken);
        var others = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => engine.ConnectAsync(server, cancellationToken)));
        await engine.ReadUntilAsync(flooding, "ready>", cancellationToken);
        await engine.WriteAsync(flooding, "stty -echo; echo qui''et; yes flood\r", cancellationToken);
        await engine.ReadUntilAsync(flooding, "quiet\r\n", cancellationToken);
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var flood = ReadAsync(engine, flooding, stop.Token);

        for (var round = 0; round < 20; round++)
        {
            await Task.WhenAll(others.Select(async (session, index) =>
            {
                await engine.WriteAsync(session, $"echo {index}-$((1000 + {round}))\r", cancellationToken);
                var output = await engine.ReadUntilAsync(session, $"{index}-{1000 + round}\r\n", cancellationToken);
                await Assert.That(output).DoesNotContain("flood");
            }));
        }

        await stop.CancelAsync();
        var printed = await flood;
        await Assert.That(printed.Length).IsGreaterThan(1024 * 1024);
        // The last read before the flood can have taken a part of its first line.
        await Assert.That(OnlyFlood().IsMatch(printed[(printed.IndexOf('\n', StringComparison.Ordinal) + 1)..])).IsTrue();
    }

    [Test]
    public async Task ManySessions_WaitingForAPassword_DoNotHoldUpOthers(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var working = await engine.ConnectAsync(server, cancellationToken);
        await engine.ReadUntilAsync(working, "ready>", cancellationToken);
        await Task.WhenAll(Enumerable.Range(0, 60).Select(_ => engine.OpenToPasswordAsync(server, cancellationToken)));

        var slowest = TimeSpan.Zero;
        for (var round = 0; round < 20; round++)
        {
            var clock = Stopwatch.StartNew();
            await engine.WriteAsync(working, $"echo $((1000 + {round}))\r", cancellationToken);
            await engine.ReadUntilAsync(working, $"{1000 + round}\r\n", cancellationToken);
            slowest = clock.Elapsed > slowest ? clock.Elapsed : slowest;
        }

        await Assert.That(slowest).IsLessThan(TimeSpan.FromSeconds(1));
    }

    [Test]
    public async Task Close_OfOneSession_LeavesTheOthers(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var closed = await engine.ConnectAsync(server, cancellationToken);
        var kept = await engine.ConnectAsync(server, cancellationToken);

        await engine.CallAsync("session/close", new { sessionId = closed }, cancellationToken);
        await engine.WriteAsync(kept, "echo $((6 * 7))\r", cancellationToken);

        await engine.ReadUntilAsync(kept, "42\r\n", cancellationToken);
        await Assert.That(engine.StatesOf(kept)[^1]).IsEqualTo("connected");
    }

    /// <summary>Reads everything that a session prints, until the test has seen enough.</summary>
    private static async Task<string> ReadAsync(EngineClient engine, string sessionId, CancellationToken cancellationToken)
    {
        var output = new StringBuilder();
        while (!cancellationToken.IsCancellationRequested)
        {
            // Without the token, so that the batch that is on its way still counts.
            var batch = await engine.CallAsync("session/readOutput", new { sessionId }, CancellationToken.None).WaitAsync(TimeSpan.FromSeconds(20), CancellationToken.None);
            output.Append(Encoding.ASCII.GetString(batch.GetProperty("data").GetBytesFromBase64()));
        }

        return output.ToString();
    }

    /// <summary>Whole lines of the flood, except where the reading stopped.</summary>
    [GeneratedRegex(@"\A(?:flood\r\n)*(?:flood\r?|floo|flo|fl|f)?\z", RegexOptions.NonBacktracking)]
    private static partial Regex OnlyFlood();
}
