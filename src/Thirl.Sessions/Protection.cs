using System.Diagnostics.CodeAnalysis;

namespace Thirl.Sessions;

/// <summary>What protects a session on its way to the host.</summary>
[SuppressMessage("Design", "CA1034", Justification = "The nested types are the only cases, and read as Protection.Encrypted.")]
public abstract record Protection
{
    private Protection()
    {
    }

    /// <param name="KeyExchange">The method that protects its keys.</param>
    /// <param name="OlderAlgorithms">The names of the older algorithms that it relies on, such as <c>aes128-cbc</c>. Only a host for which the user allowed them has any.</param>
    public sealed record Encrypted(KeyExchange KeyExchange, IReadOnlyList<string> OlderAlgorithms) : Protection;

    /// <summary>Everybody on the way can read and change it.</summary>
    public sealed record NotEncrypted : Protection;

    /// <summary>A cable from this computer to the device.</summary>
    public sealed record LocalSerial : Protection;
}
