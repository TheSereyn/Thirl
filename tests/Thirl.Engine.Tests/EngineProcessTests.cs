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
        var header = await GreetAsync(engine, cancellationToken);
        engine.StandardInput.Close();

        await Assert.That(header).StartsWith("Content-Length: ");
        await Assert.That(await engine.StandardOutput.ReadToEndAsync(cancellationToken)).Contains("\"protocolVersion\":11");
    }

    [Test]
    public async Task Engine_OnLinux_KeepsItsMemoryFromOthers(CancellationToken cancellationToken)
    {
        Skip.When(!OperatingSystem.IsLinux(), "Only Linux has this.");
        using var engine = StartEngine();
        await GreetAsync(engine, cancellationToken);

        // Linux gives the files of such a process to root.
        await Assert.That(() => File.ReadAllBytes($"/proc/{engine.Id}/environ")).Throws<UnauthorizedAccessException>();
        engine.StandardInput.Close();
        await engine.WaitForExitAsync(cancellationToken).WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
    }

    [Test]
    public async Task Engine_WithoutDiagnostics_AsWhenPackaged_AnswersAndOffersNoneToOthers(CancellationToken cancellationToken)
    {
        using var engine = StartEngine([Path.GetTempPath()], ("DOTNET_EnableDiagnostics", "0"), ("DOTNET_DbgEnableMiniDump", "0"));

        await Assert.That(await GreetAsync(engine, cancellationToken)).StartsWith("Content-Length: ");

        // Where .NET listens for them on Linux.
        await Assert.That(Directory.GetFiles(Path.GetTempPath(), $"dotnet-diagnostic-{engine.Id}-*")).IsEmpty();
        engine.StandardInput.Close();
        await engine.WaitForExitAsync(cancellationToken).WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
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

    /// <summary>Says hello, and returns the first line of the answer.</summary>
    private static async Task<string?> GreetAsync(Process engine, CancellationToken cancellationToken)
    {
        const string Hello = /*lang=json,strict*/ """{"jsonrpc":"2.0","id":1,"method":"engine/hello","params":{"protocolVersion":11}}""";
        await engine.StandardInput.WriteAsync($"Content-Length: {Encoding.UTF8.GetByteCount(Hello)}\r\n\r\n{Hello}".AsMemory(), cancellationToken);
        await engine.StandardInput.FlushAsync(cancellationToken);
        return await engine.StandardOutput.ReadLineAsync(cancellationToken).AsTask().WaitAsync(TimeSpan.FromSeconds(10), cancellationToken);
    }

    private static Process StartEngine()
    {
        return StartEngine([Path.GetTempPath()]);
    }

    private static Process StartEngine(string[] arguments, params (string Name, string Value)[] variables)
    {
        // The build copies the engine beside the tests, with its own executable.
        var name = OperatingSystem.IsWindows() ? "Thirl.Engine.exe" : "Thirl.Engine";
        var start = new ProcessStartInfo(Path.Combine(AppContext.BaseDirectory, name), arguments)
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            UseShellExecute = false,
        };
        foreach (var (variable, value) in variables)
        {
            start.Environment[variable] = value;
        }

        return Process.Start(start) ?? throw new InvalidOperationException("The engine did not start.");
    }
}
