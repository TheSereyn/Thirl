namespace Thirl.Contracts;

/// <summary>What Thirl remembers about how the user wants it.</summary>
/// <param name="KeepPasswords">Whether a session keeps its password in memory, to sign in again after a drop.</param>
/// <param name="TerminalFont">The name of an installed font. Empty for the one that comes with Thirl.</param>
/// <param name="TerminalFontSize">In pixels.</param>
/// <param name="TerminalLineHeight">The height of a row, as a multiple of the height of the font.</param>
public sealed record SettingsInfo(
    bool ScreenReaderMode,
    bool KeepPasswords,
    TerminalScheme TerminalScheme,
    string TerminalFont,
    int TerminalFontSize,
    double TerminalLineHeight);

/// <summary>The colours of the terminal. The interface has their values.</summary>
public enum TerminalScheme
{
    Thirl,
    GruvboxDark,
    Dracula,
    HighContrast,
}

/// <param name="Settings">The settings, with the default for each one that is missing or cannot be right.</param>
/// <param name="IsUnreadable">There is a file, but it is damaged or cannot be opened. So these are the defaults.</param>
public sealed record ReadSettingsResponse(SettingsInfo Settings, bool IsUnreadable);

/// <summary>The settings to change. One that is null stays as it is.</summary>
public sealed record ChangeSettingsRequest(
    bool? ScreenReaderMode = null,
    bool? KeepPasswords = null,
    TerminalScheme? TerminalScheme = null,
    string? TerminalFont = null,
    int? TerminalFontSize = null,
    double? TerminalLineHeight = null);
