namespace Thirl.Sessions;

/// <summary>What came of signing in with a key. The interface turns each into words.</summary>
public enum KeyResult
{
    /// <summary>The host allows no sign-in with a key, or did not ask for one.</summary>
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
}
