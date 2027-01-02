using System.Diagnostics;

namespace Thirl.Engine.Tests;

/// <summary>Runs the tools of OpenSSH for a test.</summary>
internal static class OpenSshTools
{
    /// <summary>Makes a key with ssh-keygen. Returns where it is, and the line for the host.</summary>
    public static async Task<(string Path, string PublicKey)> MakeKeyAsync(string folder, string type, CancellationToken cancellationToken, string options = "", string passphrase = "", string name = "")
    {
        var path = Path.Combine(folder, $"id_{type}{name}");
        await RunAsync("ssh-keygen", ["-q", "-t", type, .. options.Split(' ', StringSplitOptions.RemoveEmptyEntries), "-N", passphrase, "-f", path], cancellationToken);
        return (path, (await File.ReadAllTextAsync($"{path}.pub", cancellationToken)).Trim());
    }

    /// <summary>Runs a program to its end, and returns what it printed.</summary>
    /// <param name="program">Its name.</param>
    /// <param name="arguments">Its arguments.</param>
    /// <param name="cancellationToken">Stops the wait.</param>
    /// <param name="environment">What to add to the environment.</param>
    public static async Task<string> RunAsync(string program, string[] arguments, CancellationToken cancellationToken, params (string Name, string Value)[] environment)
    {
        var start = new ProcessStartInfo(program, arguments) { RedirectStandardOutput = true, RedirectStandardError = true };
        foreach (var (name, value) in environment)
        {
            start.Environment[name] = value;
        }

        using var process = Process.Start(start) ?? throw new InvalidOperationException($"{program} did not start.");
        var output = process.StandardOutput.ReadToEndAsync(cancellationToken);
        var error = await process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken);
        return process.ExitCode == 0 ? await output : throw new InvalidOperationException($"{program} failed: {error}");
    }
}
