namespace Thirl.Sessions;

/// <summary>How to sign in to an SSH host, and what the user allowed for it.</summary>
public sealed record SshSettings
{
    private const int LongestPasswordId = 100;

    /// <summary>The longest path of Linux. Those of Windows are shorter in practice.</summary>
    private const int LongestPath = 4096;

    /// <param name="passwordId">The saved password to sign in with, or null to ask the user.</param>
    /// <param name="keyFile">The path of the private key to sign in with, or null for a password.</param>
    /// <param name="allowsOlderAlgorithms">The user allowed algorithms for the host that are less safe, for when it has no better ones.</param>
    /// <exception cref="ArgumentException">One of them is not valid, or there are two ways to sign in.</exception>
    public SshSettings(string? passwordId = null, string? keyFile = null, bool allowsOlderAlgorithms = false)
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

        if (passwordId is not null && keyFile is not null)
        {
            throw new ArgumentException("A host has a saved password or a key file, and not both.", nameof(keyFile));
        }

        PasswordId = passwordId;
        KeyFile = keyFile;
        AllowsOlderAlgorithms = allowsOlderAlgorithms;
    }

    /// <summary>What a host has when the user chose nothing. Also what every host has that is not reached over SSH.</summary>
    public static SshSettings Default { get; } = new();

    /// <summary>The saved password to sign in with, or null to ask the user. Only the vault knows whether that is there.</summary>
    public string? PasswordId { get; }

    /// <summary>The path of the private key to sign in with, or null for a password. Never the key itself.</summary>
    public string? KeyFile { get; }

    /// <summary>The user allowed algorithms for the host that are less safe, for when it has no better ones.</summary>
    public bool AllowsOlderAlgorithms { get; }

    /// <summary>The same with another saved password, or with none.</summary>
    /// <exception cref="ArgumentException">The id is not valid, or the host has a key file.</exception>
    public SshSettings WithPassword(string? id)
    {
        return new SshSettings(id, KeyFile, AllowsOlderAlgorithms);
    }
}
