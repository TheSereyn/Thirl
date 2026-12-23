using System.Security.Cryptography;
using System.Text;

namespace Thirl.Sessions;

/// <summary>A secret that can be read, for as short as possible. Its one copy does not move in memory, and is overwritten at the end.</summary>
public sealed class Secret : IDisposable
{
    private readonly byte[] _bytes;

    private Secret(int length)
    {
        _bytes = GC.AllocateArray<byte>(length, pinned: true);
    }

    /// <summary>The bytes themselves, in UTF-8, and no copy. Zeros once this is disposed.</summary>
    public ReadOnlyMemory<byte> Bytes => _bytes;

    public static Secret Of(string text)
    {
        ArgumentNullException.ThrowIfNull(text);
        var secret = new Secret(Encoding.UTF8.GetByteCount(text));
        Encoding.UTF8.GetBytes(text, secret._bytes);
        return secret;
    }

    public void Dispose()
    {
        CryptographicOperations.ZeroMemory(_bytes);
    }

    /// <summary>Lets something write the secret, and overwrites what it wrote when it fails.</summary>
    internal static Secret Create(int length, Action<Memory<byte>> write)
    {
        var secret = new Secret(length);
        try
        {
            write(secret._bytes);
            return secret;
        }
        catch
        {
            secret.Dispose();
            throw;
        }
    }
}
