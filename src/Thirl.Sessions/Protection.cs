using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>What protects a session on its way to the host.</summary>
[SuppressMessage("Design", "CA1034", Justification = "The nested types are the only cases, and read as Protection.Encrypted.")]
public abstract record Protection
{
    private Protection()
    {
    }

    public sealed record Encrypted(KeyExchange KeyExchange) : Protection;

    /// <summary>Everybody on the way can read and change it.</summary>
    public sealed record NotEncrypted : Protection;

    /// <summary>A cable from this computer to the device.</summary>
    public sealed record LocalSerial : Protection;
}
