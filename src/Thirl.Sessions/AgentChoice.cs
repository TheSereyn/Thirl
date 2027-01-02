using System.Buffers.Text;
using System.Security.Cryptography;

namespace Thirl.Sessions;

/// <summary>The user signs in to a host with their SSH agent.</summary>
public sealed record AgentChoice
{
    private const string Hash = "SHA256:";

    /// <param name="fingerprint">Of the one key to use, or null for any key that the agent has.</param>
    /// <exception cref="ArgumentException">It is no fingerprint.</exception>
    public AgentChoice(string? fingerprint = null)
    {
        if (fingerprint is not null && !IsFingerprint(fingerprint))
        {
            throw new ArgumentException("The fingerprint of the key is not valid.", nameof(fingerprint));
        }

        Fingerprint = fingerprint;
    }

    /// <summary>Of the one key to use, as OpenSSH shows it, or null for any key that the agent has.</summary>
    public string? Fingerprint { get; }

    private static bool IsFingerprint(string text)
    {
        // OpenSSH leaves out the = at the end.
        return text.StartsWith(Hash, StringComparison.Ordinal)
            && text[^1] != '='
            && Base64.IsValid(text.AsSpan(Hash.Length).ToString() + "=", out var length)
            && length == SHA256.HashSizeInBytes;
    }
}
