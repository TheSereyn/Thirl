using System.Text;

namespace Thirl.Engine.Tests;

/// <summary>What happens when a host prints more than the interface reads.</summary>
[RequiresOpenSshServer]
[NotInParallel] // They measure memory and time.
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class FloodTests(OpenSshServer server)
{
    private const int Megabyte = 1024 * 1024;
    private static readonly TimeSpan _pause = TimeSpan.FromSeconds(3);

    [Test]
    public async Task Flood_WithASlowReader_HoldsTheHostBackAndStopsOnControlC(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken);
        var before = GC.GetTotalMemory(forceFullCollection: true);

        await engine.WriteAsync(session, "yes flood | head -c 1G; echo sto''pped\r", cancellationToken);
        await engine.ReadUntilAsync(session, "flood\r\nflood\r\n", cancellationToken);
        await Task.Delay(_pause, cancellationToken);

        var growth = GC.GetTotalMemory(forceFullCollection: true) - before;
        await Assert.That(growth).IsLessThan(20 * Megabyte);

        // Nothing has been read since, so this has to pass a host that is held up.
        await engine.WriteAsync(session, "\u0003", cancellationToken);
        await engine.WriteAsync(session, "echo sto''pped\r", cancellationToken);
        var read = await CountUntilAsync(engine, session, "stopped\r\n", cancellationToken);
        await Assert.That(read).IsLessThan(100 * Megabyte);
    }

    [Test]
    public async Task Close_DuringAFlood_DoesNotWaitForTheReader(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.WriteAsync(session, "yes flood\r", cancellationToken);
        await Task.Delay(TimeSpan.FromSeconds(1), cancellationToken);

        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("closedByUser");
    }

    [Test]
    public async Task Exit_AfterAFlood_LosesNoOutput(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();
        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.WriteAsync(session, "stty -echo; echo qui''et\r", cancellationToken);
        await engine.ReadUntilAsync(session, "quiet\r\n", cancellationToken);
        await engine.WriteAsync(session, "yes 1234567 | head -n 1000000; echo la''st; exit\r", cancellationToken);
        await Task.Delay(TimeSpan.FromSeconds(1), cancellationToken);

        // Each line is seven digits, and the terminal of the host ends it with two characters.
        var read = await CountUntilAsync(engine, session, "last\r\n", cancellationToken);

        await Assert.That(read).IsBetween(9_000_000 + "last\r\n".Length, 9_000_100);
        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("closedByHost");
    }

    /// <summary>Reads until the output ends with a text, and returns how many bytes that took.</summary>
    private static async Task<long> CountUntilAsync(EngineClient engine, string sessionId, string expected, CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(TimeSpan.FromSeconds(30));
        var count = 0L;
        var tail = "";
        while (!tail.Contains(expected, StringComparison.Ordinal))
        {
            var batch = await engine.CallAsync("session/readOutput", new { sessionId }, limit.Token);
            var data = batch.GetProperty("data").GetBytesFromBase64();
            count += data.Length;
            tail += Encoding.ASCII.GetString(data);
            tail = tail[^Math.Min(tail.Length, 512)..];
            if (batch.GetProperty("completed").GetBoolean())
            {
                throw new InvalidOperationException($"The output ended without '{expected}': {tail}");
            }
        }

        return count;
    }
}
