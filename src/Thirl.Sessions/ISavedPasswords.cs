namespace Thirl.Sessions;

/// <summary>The passwords that the user saved. A session takes one for each sign-in, and keeps no copy.</summary>
public interface ISavedPasswords
{
    /// <summary>Gets a password to send to one host.</summary>
    Task<SavedPasswordAnswer> TakeAsync(string id, HostPlace host, CancellationToken cancellationToken);

    /// <summary>The user wants the password sent to this host, after a <see cref="SavedPasswordQuestion"/>.</summary>
    /// <param name="id">Which one.</param>
    /// <param name="host">Where it may go from now on.</param>
    /// <param name="knowsOfRefusal">The user was told that a host refused it, so it may go to every host on its list again.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <returns>What is wrong, or null when it is allowed.</returns>
    Task<SavedPasswordProblem?> AllowAsync(string id, HostPlace host, bool knowsOfRefusal, CancellationToken cancellationToken);

    /// <summary>Whether nothing took the place of the password since.</summary>
    bool IsCurrent(SavedPasswordVersion version);

    /// <summary>A host refused the password. From this call on, no host gets it until the user has said so. One that was replaced since is left alone. Never fails, and cannot be stopped, because it matters also after the session is closed.</summary>
    Task RefuseAsync(SavedPasswordVersion refused);

    /// <summary>Completes when the user has unlocked them, or at once when they are.</summary>
    Task WaitUntilOpenAsync(CancellationToken cancellationToken);
}

/// <param name="Password">For the caller to dispose. Null when there is a problem or a question.</param>
/// <param name="Problem">Why there is no password.</param>
/// <param name="Question">What the user has to decide before it can be sent.</param>
/// <param name="Version">What the password or the question is about.</param>
public sealed record SavedPasswordAnswer(Secret? Password, SavedPasswordProblem? Problem = null, SavedPasswordQuestion? Question = null, SavedPasswordVersion? Version = null);

/// <summary>A saved password as it was at one time. The user can put another one in its place while a session still waits for a host.</summary>
/// <param name="Id">Which one.</param>
/// <param name="Name">What the user calls it.</param>
/// <param name="Number">How often it was replaced since Thirl started.</param>
public sealed record SavedPasswordVersion(string Id, string Name, int Number);

/// <summary>Whether to send a saved password to a host. At least one of the two is the reason to ask.</summary>
/// <param name="Name">What the user calls the password.</param>
/// <param name="Host">Where it would go.</param>
/// <param name="IsOtherHost">The user neither saved it for this host nor agreed to send it there.</param>
/// <param name="WasRefused">A host refused it, and another wrong try can lock the user out.</param>
public sealed record SavedPasswordQuestion(string Name, HostPlace Host, bool IsOtherHost, bool WasRefused);

/// <summary>Why a saved password cannot sign a session in.</summary>
public enum SavedPasswordProblem
{
    /// <summary>The user has to give the master password first.</summary>
    Closed,

    /// <summary>It is not among them, or nothing is saved at all.</summary>
    Missing,

    /// <summary>They cannot be read or saved, because the file is damaged, for example.</summary>
    Unavailable,

    /// <summary>The host did not accept it.</summary>
    Refused,
}
