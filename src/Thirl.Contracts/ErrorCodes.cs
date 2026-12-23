namespace Thirl.Contracts;

/// <summary>The codes of the errors that the engine answers with on purpose.</summary>
public static class ErrorCodes
{
    /// <summary>The two halves speak different protocol versions.</summary>
    public const int VersionMismatch = 1001;

    /// <summary>There is no session with this id.</summary>
    public const int UnknownSession = 1002;

    /// <summary>The session cannot do this at this point of its life.</summary>
    public const int WrongState = 1003;

    /// <summary>The address to connect to cannot be right.</summary>
    public const int InvalidAddress = 1004;
}
