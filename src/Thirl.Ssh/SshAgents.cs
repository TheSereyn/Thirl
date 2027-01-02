using System.Diagnostics.CodeAnalysis;
using System.Net.Sockets;
using Renci.SshNet.Security;
using SshNet.Agent;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>A key that an SSH agent of this computer has.</summary>
/// <param name="Fingerprint">Of the public key, as OpenSSH shows it.</param>
/// <param name="Type">Such as <c>ssh-ed25519</c>.</param>
/// <param name="Comment">What the user calls it. Can be empty.</param>
public sealed record AgentKey(string Fingerprint, string Type, string Comment);

/// <summary>
/// The SSH agents of this computer: the one of OpenSSH, and on Windows also Pageant. They keep the private keys, and only
/// sign with them.
/// </summary>
/// <param name="socket">Where the agent listens on Linux, or null for no agent. Not used on Windows, where an agent has a name that everybody knows.</param>
public sealed class SshAgents(string? socket)
{
    /// <summary>How long an agent has to sign, because it can ask the user first. OpenSSH's server waits as long for a sign-in.</summary>
    internal static readonly TimeSpan SignLimit = TimeSpan.FromMinutes(2);

    private const string Pipes = @"\\.\pipe\";
    private const string OpenSshPipe = "openssh-ssh-agent";
    private const int LongestComment = 200;

    /// <summary>The agents that the user's session has.</summary>
    public static SshAgents OfThisComputer()
    {
        return new SshAgents(Environment.GetEnvironmentVariable("SSH_AUTH_SOCK"));
    }

    /// <summary>The keys that the agents have and that Thirl can use.</summary>
    /// <param name="limit">The time that each agent has to answer.</param>
    /// <param name="cancellationToken">Stops the wait.</param>
    /// <returns>Null when no agent is running.</returns>
    public async Task<IReadOnlyList<AgentKey>?> ListKeysAsync(TimeSpan limit, CancellationToken cancellationToken)
    {
        var found = await ReadAsync(allowsOlder: false, limit, cancellationToken);
        return found is null ? null : [.. found.Select(one => one.Key)];
    }

    /// <summary>The same, with what signs with each key.</summary>
    /// <param name="allowsOlder">Whether an RSA key may sign with SHA-1, if the host takes nothing better.</param>
    /// <param name="limit">The time that each agent has to answer.</param>
    /// <param name="cancellationToken">Stops the wait.</param>
    internal async Task<IReadOnlyList<(AgentKey Key, IReadOnlyCollection<HostAlgorithm> Ways)>?> ReadAsync(bool allowsOlder, TimeSpan limit, CancellationToken cancellationToken)
    {
        // At the same time, because one that hangs must not keep the other waiting.
        var answers = await Task.WhenAll(Find().Select(agent => ReadAsync(agent, allowsOlder, limit, cancellationToken)));
        var running = answers.OfType<IReadOnlyList<SshAgentPrivateKey>>().ToList();
        return running.Count == 0 ? null : [.. running.SelectMany(keys => keys).Select(Describe).OfType<(AgentKey Key, IReadOnlyCollection<HostAlgorithm> Ways)>().DistinctBy(one => one.Key.Fingerprint)];
    }

    /// <returns>Null when the agent does not answer as an agent does.</returns>
    private static async Task<IReadOnlyList<SshAgentPrivateKey>?> ReadAsync(SshAgent agent, bool allowsOlder, TimeSpan limit, CancellationToken cancellationToken)
    {
        agent.IncludeLegacySshRsa = allowsOlder;
        using var stop = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        stop.CancelAfter(limit);
        try
        {
            // On another thread, because an old Pageant answers in the call itself.
            return await Task.Run(() => agent.RequestIdentitiesAsync(stop.Token), CancellationToken.None).WaitAsync(stop.Token);
        }
        catch (SshAgentFailureException)
        {
            // It is there, and keeps its keys to itself.
            return [];
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return null;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            // Any other, because the package passes on whatever a malformed answer causes. The other agent goes on.
            return null;
        }
    }

    private IEnumerable<SshAgent> Find()
    {
        if (!OperatingSystem.IsWindows())
        {
            return string.IsNullOrEmpty(socket) ? [] : [new SshAgent(socket, SignLimit)];
        }

        // Connecting to a pipe that is not there would wait for the whole time.
        var openSsh = FindPipes(OpenSshPipe).Select(pipe => new SshAgent(Pipes + pipe, SignLimit));

        // Only those with the user's own name, which a hash follows. A dot in the rest means a longer name, of another user.
        var own = $"pageant.{Environment.UserName}.";
        List<Pageant> pageants = [.. FindPipes($"{own}*").Where(pipe => !pipe.AsSpan(own.Length).Contains('.')).Select(pipe => new Pageant(Pipes + pipe, SignLimit))];

        // Every Pageant also has a window, where an older one answers, and one whose pipe has another name for the user.
        return [.. openSsh, .. pageants.Count > 0 ? pageants : [new Pageant(namedPipe: null, SignLimit)]];
    }

    private static IEnumerable<string> FindPipes(string pattern)
    {
        try
        {
            return Directory.GetFiles(Pipes, pattern).Select(path => path[Pipes.Length..]);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or ArgumentException)
        {
            return [];
        }
    }

    /// <returns>Null for a certificate, which Thirl does not use, and for what is no key.</returns>
    [SuppressMessage("Globalization", "CA1307", Justification = "The names of algorithms are ASCII.")]
    private static (AgentKey Key, IReadOnlyCollection<HostAlgorithm> Ways)? Describe(SshAgentPrivateKey key)
    {
        try
        {
            var shown = HostKey.FromBytes(key.HostKeyAlgorithms.First().Data);
            string comment = new([.. key.Comment.Where(character => !char.IsControl(character)).Take(LongestComment)]);
            return shown.Type.Contains("-cert-v") ? null : (new AgentKey(shown.Fingerprint, shown.Type, comment), key.HostKeyAlgorithms);
        }
        catch (FormatException)
        {
            return null;
        }
    }
}
