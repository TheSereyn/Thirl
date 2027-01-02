namespace Thirl.Sessions;

/// <summary>What came of signing in with a key. The interface turns each into words.</summary>
public enum KeyResult
{
    /// <summary>The host did not ask for a key, or not yet.</summary>
    NotWanted,

    /// <summary>The host does not take this key for this user.</summary>
    Refused,

    /// <summary>The host took the key, and wants something else as well.</summary>
    NeedsMore,

    /// <summary>There is no file at the path.</summary>
    FileNotFound,

    /// <summary>The user may not read the file, or it did not answer in time.</summary>
    FileNotReadable,

    /// <summary>The path is on another computer. Windows would sign in there just to open it.</summary>
    FileNotLocal,

    /// <summary>The file holds no private key, or a damaged one.</summary>
    FileDamaged,

    /// <summary>It is a private key of a type or in a format that Thirl does not support.</summary>
    FileNotSupported,

    /// <summary>No SSH agent is running, or it did not answer.</summary>
    AgentNotRunning,

    /// <summary>The SSH agent has no key that Thirl can use. One that is locked says the same.</summary>
    AgentEmpty,

    /// <summary>The SSH agent does not have the key that the user chose for the host.</summary>
    AgentKeyMissing,

    /// <summary>The SSH agent did not sign, for example because the user did not allow it there.</summary>
    AgentDeclined,
}
