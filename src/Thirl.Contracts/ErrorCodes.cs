namespace Thirl.Contracts;

/// <summary>The codes of the errors that the engine answers with on purpose.</summary>
public static class ErrorCodes
{
    /// <summary>The two halves speak different protocol versions.</summary>
    public const int VersionMismatch = 1001;

    /// <summary>There is no session with this id.</summary>
    public const int UnknownSession = 1002;

    /// <summary>The session cannot do this at this point of its life, or no session of its kind can.</summary>
    public const int WrongState = 1003;

    /// <summary>The host in the address is missing or cannot be right.</summary>
    public const int InvalidHost = 1004;

    /// <summary>The port in the address cannot be right.</summary>
    public const int InvalidPort = 1005;

    /// <summary>The username in the address cannot be right.</summary>
    public const int InvalidUsername = 1006;

    /// <summary>The address is right, but does not say who signs in.</summary>
    public const int MissingUsername = 1007;

    /// <summary>The file with the settings cannot be read or written.</summary>
    public const int SettingsUnavailable = 1008;

    /// <summary>The address has a username, and this kind of session knows none.</summary>
    public const int UnexpectedUsername = 1009;

    /// <summary>The name cannot be that of a serial port.</summary>
    public const int InvalidSerialPort = 1010;

    /// <summary>The file with the saved hosts cannot be read or written.</summary>
    public const int HostsUnavailable = 1011;

    /// <summary>There is no saved host or folder with this id. Something else can have deleted it, or damaged the list.</summary>
    public const int UnknownHost = 1012;

    /// <summary>Another folder in the same place has this name.</summary>
    public const int FolderNameTaken = 1013;

    /// <summary>Folders cannot be this deep inside each other.</summary>
    public const int FolderTooDeep = 1014;

    /// <summary>The folder holds more or less than the user was told, so it was not deleted.</summary>
    public const int FolderChanged = 1015;

    /// <summary>The username in the address has a colon, so a password can follow it. A saved host may not have one.</summary>
    public const int PasswordInAddress = 1016;

    /// <summary>A folder cannot move into itself, or into a folder inside it.</summary>
    public const int FolderInsideItself = 1017;
}
