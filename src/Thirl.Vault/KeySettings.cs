namespace Thirl.Vault;

/// <summary>How much work it is to turn a master password into a key with Argon2id.</summary>
/// <param name="MemoryKiB">The memory, in KiB.</param>
/// <param name="Passes">How often it goes over that memory.</param>
/// <param name="Lanes">How many parts of it can be filled at the same time.</param>
internal sealed record KeySettings(uint MemoryKiB, uint Passes, uint Lanes)
{
    /// <summary>For a new vault.</summary>
    public static KeySettings Usual { get; } = new(256 * 1024, 3, 4);

    /// <summary>The least that a vault can have.</summary>
    public static KeySettings Least { get; } = new(64 * 1024, 3, 4);

    /// <summary>The most that a vault can have, so that a changed file cannot use up the computer.</summary>
    public static KeySettings Most { get; } = new(1024 * 1024, 8, 8);

    public bool IsAllowed => IsBetween(MemoryKiB, Least.MemoryKiB, Most.MemoryKiB)
        && IsBetween(Passes, Least.Passes, Most.Passes)
        && IsBetween(Lanes, Least.Lanes, Most.Lanes);

    private static bool IsBetween(uint value, uint least, uint most)
    {
        return value >= least && value <= most;
    }
}
