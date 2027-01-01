namespace Thirl.Vault;

/// <summary>The vault cannot do what was asked. Its message never holds a secret.</summary>
public sealed class VaultException : Exception
{
    public VaultException()
    {
    }

    public VaultException(string message)
        : base(message)
    {
    }

    public VaultException(string message, Exception innerException)
        : base(message, innerException)
    {
    }

    internal VaultException(VaultProblem problem, Exception? inner = null)
        : base($"The vault cannot do that: {problem}.", inner)
    {
        Problem = problem;
    }

    public VaultProblem Problem { get; }
}

public enum VaultProblem
{
    /// <summary>It has to be unlocked first.</summary>
    Closed,

    /// <summary>There is no vault yet.</summary>
    Missing,

    /// <summary>There is a vault already, and a new one would replace it.</summary>
    AlreadyThere,

    Damaged,

    /// <summary>A newer Thirl made it.</summary>
    Newer,

    /// <summary>The file cannot be read or written.</summary>
    Unavailable,

    /// <summary>The master password is wrong, or the start of the file was changed. These look the same.</summary>
    WrongMasterPassword,

    /// <summary>It has too few characters.</summary>
    MasterPasswordTooShort,

    /// <summary>This computer cannot protect the key in memory.</summary>
    Unprotected,

    NotEnoughMemory,

    /// <summary>Another master password is being checked.</summary>
    Busy,

    /// <summary>It would be larger than a vault may be.</summary>
    Full,

    /// <summary>Another password has this name.</summary>
    NameTaken,

    /// <summary>There is no password with this id.</summary>
    UnknownPassword,
}

/// <summary>What the user can do with the vault now.</summary>
public enum VaultState
{
    /// <summary>There is no vault yet.</summary>
    None,

    /// <summary>It needs the master password.</summary>
    Closed,

    Open,

    Damaged,

    /// <summary>A newer Thirl made it.</summary>
    Newer,

    /// <summary>The file cannot be read.</summary>
    Unavailable,
}
