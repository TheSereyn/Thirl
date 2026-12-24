using System.Globalization;
using System.Runtime.InteropServices;
using System.Runtime.Versioning;
using System.Text;
using System.Text.RegularExpressions;
using Thirl.Sessions;

namespace Thirl.Serial;

/// <summary>Finds out what a user of Linux has to do to be allowed to use a serial port.</summary>
internal static partial class PortAccess
{
    /// <summary>Where Fedora's atomic editions keep the groups that come with the system.</summary>
    private const string SystemGroups = "/usr/lib/group";
    private const string Groups = "/etc/group";
    private const int GroupReadsAndWrites = 0b000_110_000;

    /// <summary>The group whose members may use this port. Null when there is none, or it cannot be found out.</summary>
    public static PortGroup? Find(string port)
    {
        try
        {
            return OperatingSystem.IsLinux() && GroupOf(port) is { } group
                ? Find(group, (int)File.GetUnixFileMode(port), Environment.UserName, ReadIfThere(Groups), ReadIfThere(SystemGroups))
                : null;
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or EntryPointNotFoundException)
        {
            return null;
        }
    }

    /// <param name="group">The number of the group that owns the port.</param>
    /// <param name="mode">Who may do what with the port.</param>
    /// <param name="user">The name of the user.</param>
    /// <param name="groups">The groups of this computer, in the form of /etc/group.</param>
    /// <param name="systemGroups">Those that come with the system, likewise.</param>
    internal static PortGroup? Find(uint group, int mode, string user, string groups, string systemGroups)
    {
        // The group of root can do far more than use a port.
        if (group == 0 || (mode & GroupReadsAndWrites) != GroupReadsAndWrites)
        {
            return null;
        }

        var own = Find(group, groups);
        return (own ?? Find(group, systemGroups)) is var (name, members) && NameOfGroup().IsMatch(name)
            ? new PortGroup(name, IsOnlyInSystemFile: own is null, HasUser: own is not null && members.Contains(user, StringComparer.Ordinal))
            : null;
    }

    private static (string Name, string[] Members)? Find(uint group, string groups)
    {
        foreach (var line in groups.Split('\n'))
        {
            if (line.Split(':') is [var name, _, var number, var members]
                && uint.TryParse(number, NumberStyles.None, CultureInfo.InvariantCulture, out var id) && id == group)
            {
                return (name, members.Split(','));
            }
        }

        return null;
    }

    private static string ReadIfThere(string path)
    {
        return File.Exists(path) ? File.ReadAllText(path) : "";
    }

    [SupportedOSPlatform("linux")]
    private static uint? GroupOf(string path)
    {
        // Of statx, whose answer looks the same on every processor.
        const int CurrentFolder = -100;
        const uint WantGroup = 0x10;
        const int GroupAt = 24;
        var answer = new byte[256];
        return statx(CurrentFolder, Encoding.UTF8.GetBytes(path + '\0'), 0, WantGroup, answer) == 0 ? BitConverter.ToUInt32(answer, GroupAt) : null;
    }

    [DllImport("libc")]
    [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
    private static extern int statx(int folder, byte[] path, int flags, uint wanted, byte[] answer);

    /// <summary>Those that useradd makes. The name ends up in a command that the user runs as root.</summary>
    [GeneratedRegex("^[a-z_][a-z0-9_-]*$", RegexOptions.CultureInvariant)]
    private static partial Regex NameOfGroup();
}
