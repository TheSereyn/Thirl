namespace Thirl.Contracts;

/// <summary>Whether the user's saved passwords can be used now. No message ever holds one of them on its way to the interface.</summary>
public sealed record ReadVaultResponse(VaultPhase State);

public enum VaultPhase
{
    /// <summary>There is no vault yet.</summary>
    None,

    /// <summary>It needs the master password.</summary>
    Closed,

    Open,

    /// <summary>The file cannot be right. Thirl leaves it as it is.</summary>
    Damaged,

    /// <summary>A newer Thirl made the file.</summary>
    Newer,

    /// <summary>The file cannot be read.</summary>
    Unavailable,
}

/// <summary>Tells the interface that the vault was opened or closed, or that a host refused a password. It then asks for the state and the list.</summary>
public sealed record VaultChanged;

/// <summary>The saved passwords, without the passwords themselves. Only an open vault has an answer.</summary>
public sealed record ListPasswordsResponse(IReadOnlyList<SavedPasswordInfo> Passwords);

/// <param name="Id">Tells it from the others.</param>
/// <param name="Name">What the user calls it. No other one has it.</param>
/// <param name="WasRefused">A host refused it, so Thirl asks before it sends it again.</param>
public sealed record SavedPasswordInfo(string Id, string Name, bool WasRefused);

/// <summary>Gives a saved password another name, which no other one may have.</summary>
public sealed record RenamePasswordRequest(string Id, string Name);

/// <summary>Puts another password in the place of a saved one, for all hosts that use it.</summary>
public sealed record ReplacePasswordRequest(string Id, string Password)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return nameof(ReplacePasswordRequest);
    }
}

/// <summary>Deletes a saved password. The answer is the list of hosts, in which nothing refers to it any more.</summary>
/// <param name="Hosts">How many hosts the user was told that use it. Left out when the list could not be read.</param>
public sealed record DeletePasswordRequest(string Id, int? Hosts = null);

/// <summary>Makes a vault with a master password that nobody can recover, and opens it.</summary>
public sealed record CreateVaultRequest(string MasterPassword)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return nameof(CreateVaultRequest);
    }
}

/// <summary>Opens the vault until Thirl closes.</summary>
public sealed record UnlockVaultRequest(string MasterPassword)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return nameof(UnlockVaultRequest);
    }
}

/// <summary>Puts another master password in the place of the current one. The vault is open after that.</summary>
public sealed record ChangeMasterPasswordRequest(string Current, string Wanted)
{
    /// <summary>Leaves the passwords out, so that no log can hold them.</summary>
    public override string ToString()
    {
        return nameof(ChangeMasterPasswordRequest);
    }
}
