namespace Thirl.Contracts;

/// <summary>What Thirl remembers about how the user wants it.</summary>
public sealed record SettingsInfo(bool ScreenReaderMode);

/// <param name="Settings">The settings, with the default for each one that is missing or cannot be right.</param>
/// <param name="IsUnreadable">There is a file, but it is damaged or cannot be opened. So these are the defaults.</param>
public sealed record ReadSettingsResponse(SettingsInfo Settings, bool IsUnreadable);

/// <summary>The settings to change. One that is null stays as it is.</summary>
public sealed record ChangeSettingsRequest(bool? ScreenReaderMode = null);
