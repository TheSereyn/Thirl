namespace Thirl.Sessions;

/// <summary>How to sign in to an SSH host, and what the user allowed for it.</summary>
public sealed record SshSettings
{
    private const int LongestPasswordId = 100;

    /// <summary>The longest path of Linux. Those of Windows are shorter in practice.</summary>
    private const int LongestPath = 4096;

    /// <param name="passwordId">The saved password to sign in with, or null to ask the user.</param>
    /// <param name="keyFile">The path of the private key to sign in with, or null for another way.</param>
    /// <param name="agent">How to sign in with the SSH agent, or null for another way.</param>
    /// <param name="allowsOlderAlgorithms">The user allowed algorithms for the host that are less safe, for when it has no better ones.</param>
    /// <exception cref="ArgumentException">One of them is not valid, or there is more than one way to sign in.</exception>
    public SshSettings(string? passwordId = null, string? keyFile = null, AgentChoice? agent = null, bool allowsOlderAlgorithms = false)
    {
        if (passwordId is not null && (string.IsNullOrWhiteSpace(passwordId) || passwordId.Length > LongestPasswordId))
        {
            throw new ArgumentException("The id of the password is not valid.", nameof(passwordId));
        }

        // Whether it is a path on this computer shows when it is used, because the list of hosts can come from another one.
        if (keyFile is not null && (string.IsNullOrWhiteSpace(keyFile) || keyFile.Length > LongestPath || keyFile.Any(char.IsControl)))
        {
            throw new ArgumentException("The path of the key file is not valid.", nameof(keyFile));
        }

        if ((passwordId is null ? 0 : 1) + (keyFile is null ? 0 : 1) + (agent is null ? 0 : 1) > 1)
        {
            throw new ArgumentException("A host has a saved password, a key file or the SSH agent, and only one of them.");
        }

        PasswordId = passwordId;
        KeyFile = keyFile;
        Agent = agent;
        AllowsOlderAlgorithms = allowsOlderAlgorithms;
    }

    /// <summary>What a host has when the user chose nothing. Also what every host has that is not reached over SSH.</summary>
    public static SshSettings Default { get; } = new();

    /// <summary>The saved password to sign in with, or null to ask the user. Only the vault knows whether that is there.</summary>
    public string? PasswordId { get; }

    /// <summary>The path of the private key to sign in with, or null for another way. Never the key itself.</summary>
    public string? KeyFile { get; }

    /// <summary>How to sign in with the SSH agent, or null for another way.</summary>
    public AgentChoice? Agent { get; }

    /// <summary>It signs in with a key. The user still types a password when that does not do, but the host has no saved one.</summary>
    public bool UsesKey => KeyFile is not null || Agent is not null;

    /// <summary>The user allowed algorithms for the host that are less safe, for when it has no better ones.</summary>
    public bool AllowsOlderAlgorithms { get; }

    /// <summary>The same with another saved password, or with none.</summary>
    /// <exception cref="ArgumentException">The id is not valid, or the host signs in with a key.</exception>
    public SshSettings WithPassword(string? id)
    {
        return new SshSettings(id, KeyFile, Agent, AllowsOlderAlgorithms);
    }
}
