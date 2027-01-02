using Renci.SshNet.Security;
using SshNet.Agent;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>The keys of the user's SSH agent, for one sign-in. The agent signs with them, and can ask the user each time.</summary>
internal sealed class AgentKeys : UserKeys
{
    private readonly SignInProgress _progress;
    private HostAlgorithm? _lastUsed;
    private volatile bool _isSigning;

    private AgentKeys(IEnumerable<HostAlgorithm> ways, SignInProgress progress)
    {
        _progress = progress;
        HostKeyAlgorithms = [.. ways.Select(way => new Way(way, this))];
    }

    public override IReadOnlyCollection<HostAlgorithm> HostKeyAlgorithms { get; }

    public override bool HasUsedSha1 => _lastUsed?.Name == Algorithms.RsaWithSha1;

    public override byte[]? LastUsed => _lastUsed?.Data;

    public override bool IsSigning => _isSigning;

    /// <summary>Asks the agents for their keys.</summary>
    /// <param name="agents">The agents.</param>
    /// <param name="fingerprint">The key that the user chose for the host, or null for all of them.</param>
    /// <param name="allowsOlder">Whether an RSA key may sign with SHA-1.</param>
    /// <param name="progress">Follows the sign-in, which waits for the user while the agent signs.</param>
    /// <param name="limit">The time that an agent has to say which keys it has.</param>
    /// <param name="cancellationToken">Stops the wait.</param>
    /// <returns>The keys, or else why there are none.</returns>
    public static async Task<(UserKeys? Keys, KeyResult? Problem)> LoadAsync(SshAgents agents, string? fingerprint, bool allowsOlder, SignInProgress progress, TimeSpan limit, CancellationToken cancellationToken)
    {
        var all = await agents.ReadAsync(allowsOlder, limit, cancellationToken);
        if (all is null)
        {
            return (null, KeyResult.AgentNotRunning);
        }

        if (all.Count == 0)
        {
            return (null, KeyResult.AgentEmpty);
        }

        var wanted = all.Where(one => fingerprint is null || one.Key.Fingerprint == fingerprint).ToList();
        return wanted.Count == 0 ? (null, KeyResult.AgentKeyMissing) : (new AgentKeys(wanted.SelectMany(one => one.Ways), progress), null);
    }

    private byte[] Sign(HostAlgorithm way, byte[] data)
    {
        _lastUsed = way;
        _isSigning = true;
        try
        {
            // The agent can wait for the user, so the time of the host does not count. An older Pageant has no limit of its own.
            var signature = _progress.Ask(cancellationToken => Task.Run(() => way.Sign(data), cancellationToken).WaitAsync(SshAgents.SignLimit, cancellationToken));
            _isSigning = false;
            return signature;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            // Any other, because the package passes on whatever a malformed answer causes. When the host hangs up
            // instead, the agent still has to sign.
            _isSigning = false;
            throw new SshAgentException("The agent did not sign.", error);
        }
    }

    /// <summary>One way to sign with one key. It tells the sign-in that the agent has to act.</summary>
    private sealed class Way(HostAlgorithm inner, AgentKeys keys) : HostAlgorithm(inner.Name)
    {
        public override byte[] Data => inner.Data;

        public override byte[] Sign(byte[] data)
        {
            return keys.Sign(inner, data);
        }

        public override bool VerifySignature(byte[] data, byte[] signature)
        {
            return inner.VerifySignature(data, signature);
        }
    }
}
