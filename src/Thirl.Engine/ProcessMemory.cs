using System.Runtime.InteropServices;

namespace Thirl.Engine;

/// <summary>Keeps the memory of the engine, which can hold a password for a moment, from others on the computer.</summary>
internal static class ProcessMemory
{
    private const int SetDumpable = 4;

    /// <summary>
    /// On Linux, stops core dumps, and stops other programs of the same user from reading or attaching. The
    /// app switches off .NET's own diagnostics when it starts the engine, because .NET reads that first.
    /// </summary>
    public static void HideFromOthers()
    {
        if (OperatingSystem.IsLinux() && prctl(SetDumpable, 0, 0, 0, 0) != 0)
        {
            Console.Error.WriteLine($"Other programs of the user can read the engine's memory: {Marshal.GetLastPInvokeErrorMessage()}");
        }
    }

    [DllImport("libc", SetLastError = true)]
    [DefaultDllImportSearchPaths(DllImportSearchPath.SafeDirectories)]
    private static extern int prctl(int option, nuint first, nuint second, nuint third, nuint fourth);
}
