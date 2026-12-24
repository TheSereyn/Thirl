namespace Thirl.Sessions;

/// <summary>The group of Linux whose members may use a serial port.</summary>
/// <param name="Name">Safe to use in a command.</param>
/// <param name="IsOnlyInSystemFile">Only the operating system's own file has it, where nobody can be added.</param>
/// <param name="HasUser">The user is a member already, and only has to log in again.</param>
public sealed record PortGroup(string Name, bool IsOnlyInSystemFile, bool HasUser);
