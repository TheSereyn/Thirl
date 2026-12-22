using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace Thirl.Sessions;

/// <summary>The public key that a host proves its identity with. Two are equal when their bytes are.</summary>
public sealed record HostKey
{
    private HostKey(string type, string encoded)
    {
        Type = type;
        Encoded = encoded;
    }

    /// <summary>The type of the key, such as <c>ssh-ed25519</c>.</summary>
    public string Type { get; }

    /// <summary>The whole key in base64, as OpenSSH writes it.</summary>
    public string Encoded { get; }

    /// <summary>The fingerprint as OpenSSH shows it, such as <c>SHA256:…</c>.</summary>
    public string Fingerprint => "SHA256:" + Convert.ToBase64String(SHA256.HashData(Convert.FromBase64String(Encoded))).TrimEnd('=');

    /// <summary>Reads a key in the SSH wire format, which starts with the length and the name of its type.</summary>
    public static HostKey FromBytes(ReadOnlySpan<byte> key)
    {
        var length = key.Length < sizeof(int) ? 0 : BinaryPrimitives.ReadInt32BigEndian(key);
        if (length is < 1 or > 64 || key.Length - sizeof(int) <= length)
        {
            throw new FormatException("The host key has no type.");
        }

        return new HostKey(Encoding.ASCII.GetString(key.Slice(sizeof(int), length)), Convert.ToBase64String(key));
    }
}
