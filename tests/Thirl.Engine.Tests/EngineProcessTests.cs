using System.Diagnostics;
using System.Text;

namespace Thirl.Engine.Tests;

public sealed class EngineProcessTests
{
    [Test]
    public async Task Engine_WhenTheInterfaceClosesStdin_ExitsCleanly(CancellationToken cancellationToken)
    {
        using var engine = StartEngine();

        engine.StandardInput.Close();
        await engine.WaitForExitAsync(cancellationToken).WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);

        await Assert.That(engine.ExitCode).IsEqualTo(0);
    }

    [Test]
    public async Task Engine_WhenGreeted_WritesOnlyMessagesToStdout(CancellationToken cancellationToken)
    {
        using var engine = StartEngine();
        const string Hello = /*lang=json,strict*/ """{"jsonrpc":"2.0","id":1,"method":"engine/hello","params":{"protocolVersion":3}}""";

        await engine.StandardInput.WriteAsync($"Content-Length: {Encoding.UTF8.GetByteCount(Hello)}\r\n\r\n{Hello}".AsMemory(), cancellationToken);
        await engine.StandardInput.FlushAsync(cancellationToken);
        var header = await engine.StandardOutput.ReadLineAsync(cancellationToken).AsTask().WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
        engine.StandardInput.Close();

        await Assert.That(header).StartsWith("Content-Length: ");
        await Assert.That(await engine.StandardOutput.ReadToEndAsync(cancellationToken)).Contains("\"protocolVersion\":3");
    }

    [Test]
    [Arguments]
    [Arguments("not/a/full/path")]
    public async Task Engine_WithoutAUsableDataFolder_DoesNotStart(params string[] arguments)
    {
        using var engine = StartEngine(arguments);

        await engine.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(10));

        await Assert.That(engine.ExitCode).IsEqualTo(2);
    }

    private static Process StartEngine()
    {
        return StartEngine([Path.GetTempPath()]);
    }

    private static Process StartEngine(string[] arguments)
    {
        // The build copies the engine beside the tests, with its own executable.
        var name = OperatingSystem.IsWindows() ? "Thirl.Engine.exe" : "Thirl.Engine";
        return Process.Start(new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory, name), arguments)
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            UseShellExecute = false,
        }) ?? throw new InvalidOperationException("The engine did not start.");
    }
}
