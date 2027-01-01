namespace Thirl.Sessions;

/// <summary>The passwords that the user saved. A session takes one for each sign-in, and keeps no copy.</summary>
public interface ISavedPasswords
{
    /// <summary>Gets a password to send to one host.</summary>
    Task<SavedPasswordAnswer> TakeAsync(string id, HostPlace host, CancellationToken cancellationToken);

    /// <summary>Completes when the user has unlocked them, or at once when they are.</summary>
    Task WaitUntilOpenAsync(CancellationToken cancellationToken);
}

/// <param name="Password">For the caller to dispose. Null when there is a problem.</param>
/// <param name="Problem">Null when there is a password.</param>
public sealed record SavedPasswordAnswer(Secret? Password, SavedPasswordProblem? Problem = null);

/// <summary>Why a saved password cannot sign a session in.</summary>
public enum SavedPasswordProblem
{
    /// <summary>The user has to give the master password first.</summary>
    Closed,

    /// <summary>It is not among them, or nothing is saved at all.</summary>
    Missing,

    /// <summary>The user did not save it for this host.</summary>
    OtherHost,

    /// <summary>They cannot be read, because the file is damaged, for example.</summary>
    Unavailable,

    /// <summary>The host did not accept it.</summary>
    Refused,
}
