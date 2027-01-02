using System.Diagnostics;

namespace Thirl.Engine.Tests;

/// <summary>A real SSH agent of OpenSSH, with a socket of its own. It is gone after the test.</summary>
internal sealed class OpenSshAgent : IAsyncDisposable
{
    private readonly string _folder = Directory.CreateTempSubdirectory("thirl-").FullName;
    private readonly Process _process;

    /// <param name="askPass">The program that the agent runs to ask whether it may use a key.</param>
    private OpenSshAgent(string askPass)
    {
        Socket = Path.Combine(_folder, "agent");
        var start = new ProcessStartInfo("ssh-agent", ["-D", "-a", Socket]) { RedirectStandardOutput = true, RedirectStandardError = true };
        start.Environment["SSH_ASKPASS"] = askPass;
        start.Environment["SSH_ASKPASS_REQUIRE"] = "force";
        _process = Process.Start(start) ?? throw new InvalidOperationException("The agent did not start.");
    }

    public string Socket { get; }

    /// <param name="cancellationToken">Stops the wait.</param>
    /// <param name="askPass">The program that the agent runs to ask the user. This one always says no.</param>
    public static async Task<OpenSshAgent> StartAsync(CancellationToken cancellationToken, string askPass = "/bin/false")
    {
        var agent = new OpenSshAgent(askPass);
        while (!File.Exists(agent.Socket))
        {
            await Task.Delay(10, cancellationToken);
        }

        return agent;
    }

    /// <summary>Makes a key and gives it to the agent alone. Returns its fingerprint, and the line for the host.</summary>
    public async Task<(string Fingerprint, string PublicKey)> AddKeyAsync(string type, CancellationToken cancellationToken, string name = "", params string[] options)
    {
        var (path, publicKey) = await OpenSshTools.MakeKeyAsync(_folder, type, cancellationToken, $"-C key{name}", name: name);
        await ToolAsync(cancellationToken, [.. options, path]);
        File.Delete(path);
        return ((await OpenSshTools.RunAsync("ssh-keygen", ["-l", "-f", $"{path}.pub"], cancellationToken)).Split(' ')[1], publicKey);
    }

    public Task RemoveKeysAsync(CancellationToken cancellationToken)
    {
        return ToolAsync(cancellationToken, "-D");
    }

    /// <summary>Makes the agent stop answering, without going away.</summary>
    public Task FreezeAsync(CancellationToken cancellationToken)
    {
        return OpenSshTools.RunAsync("kill", ["-STOP", $"{_process.Id}"], cancellationToken);
    }

    public async ValueTask DisposeAsync()
    {
        _process.Kill();
        await _process.WaitForExitAsync();
        _process.Dispose();
        Directory.Delete(_folder, recursive: true);
    }

    private Task<string> ToolAsync(CancellationToken cancellationToken, params string[] arguments)
    {
        return OpenSshTools.RunAsync("ssh-add", ["-q", .. arguments], cancellationToken, ("SSH_AUTH_SOCK", Socket));
    }
}
