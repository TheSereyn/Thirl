using System.Collections.Concurrent;
using System.Diagnostics;
using System.Globalization;
using TUnit.Core.Interfaces;

namespace Thirl.Engine.Tests;

/// <summary>
/// A real OpenSSH server on a loopback port, with a temporary account. The script that runs it
/// removes everything when its input closes, also when the test process crashes.
/// </summary>
public class OpenSshServer : IAsyncInitializer, IAsyncDisposable
{
    private readonly string[] _arguments;
    private readonly ConcurrentQueue<string> _log = [];
    private Process? _process;

    public OpenSshServer()
        : this([])
    {
    }

    protected OpenSshServer(params string[] arguments)
    {
        _arguments = arguments;
    }

    public int Port { get; private set; }

    public string User { get; private set; } = "";

    public string Password { get; private set; } = "";

    /// <summary>What the server logged, at the level DEBUG1. It names every attempt to sign in.</summary>
    public string Log => string.Join('\n', _log);

    public string Address => $"{User}@127.0.0.1:{Port}";

    /// <summary>Starts a server for one test. The arguments are those of tests/openssh-server/run.sh.</summary>
    public static async Task<OpenSshServer> StartAsync(params string[] arguments)
    {
        var server = new OpenSshServer(arguments);
        await server.InitializeAsync();
        return server;
    }

    /// <summary>The key that a server offers, as OpenSSH writes it: its type and the key in base64.</summary>
    public static async Task<string> ScanKeyAsync(int port, string type, CancellationToken cancellationToken)
    {
        using var scan = Process.Start(new ProcessStartInfo("ssh-keyscan", ["-t", type, "-p", $"{port}", "127.0.0.1"])
        {
            RedirectStandardOutput = true,
            RedirectStandardError = true,
        }) ?? throw new InvalidOperationException("ssh-keyscan did not start.");
        var output = await scan.StandardOutput.ReadToEndAsync(cancellationToken);
        return output.Split('\n').First(line => !line.StartsWith('#', StringComparison.Ordinal)).Split(' ', 2)[1];
    }

    public async Task InitializeAsync()
    {
        string[] script = ["-n", "bash", Path.Combine(AppContext.BaseDirectory, "run-openssh-server.sh")];
        _process = Process.Start(new ProcessStartInfo("sudo", [.. script, .. _arguments])
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
        }) ?? throw new InvalidOperationException("The OpenSSH server did not start.");

        _process.ErrorDataReceived += (_, line) => _log.Enqueue(line.Data ?? "");
        _process.BeginErrorReadLine();

        string? answer;
        try
        {
            answer = await _process.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(30));
        }
        catch (TimeoutException error)
        {
            throw new TimeoutException($"The OpenSSH server did not start in time. Its log:\n{Log}", error);
        }

        if (answer?.Split(' ') is not ["ready", var port, var user, var password])
        {
            throw new InvalidOperationException($"The OpenSSH server did not start. It said: {answer}\n{Log}");
        }

        Port = int.Parse(port, CultureInfo.InvariantCulture);
        User = user;
        Password = password;
    }

    public async ValueTask DisposeAsync()
    {
        if (_process is not null)
        {
            _process.StandardInput.Close();
            await _process.WaitForExitAsync().WaitAsync(TimeSpan.FromSeconds(30));
            _process.Dispose();
            _process = null;
        }

        GC.SuppressFinalize(this);
    }
}
