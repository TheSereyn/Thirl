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

    public string Address => $"{User}@127.0.0.1:{Port}";

    /// <summary>Starts a server for one test. The arguments are those of tests/openssh-server/run.sh.</summary>
    public static async Task<OpenSshServer> StartAsync(params string[] arguments)
    {
        var server = new OpenSshServer(arguments);
        await server.InitializeAsync();
        return server;
    }

    public async Task InitializeAsync()
    {
        string[] script = ["-n", "bash", Path.Combine(AppContext.BaseDirectory, "run-openssh-server.sh")];
        _process = Process.Start(new ProcessStartInfo("sudo", [.. script, .. _arguments])
        {
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            UseShellExecute = false,
        }) ?? throw new InvalidOperationException("The OpenSSH server did not start.");

        var answer = await _process.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(30));
        if (answer?.Split(' ') is not ["ready", var port, var user, var password])
        {
            throw new InvalidOperationException($"The OpenSSH server did not start. It said: {answer}");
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
