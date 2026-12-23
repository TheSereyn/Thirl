using System.Security.Cryptography;

namespace Thirl.Sessions;

/// <summary>An encrypted password in memory, with a key of its own. Without the key, nobody can read it.</summary>
internal sealed class KeptPassword : IDisposable
{
    private readonly IGuardedKey _key;
    private readonly byte[] _nonce = RandomNumberGenerator.GetBytes(AesGcm.NonceByteSizes.MaxSize);
    private readonly byte[] _tag = new byte[AesGcm.TagByteSizes.MaxSize];
    private readonly byte[] _encrypted;

    private KeptPassword(IGuardedKey key, Secret password)
    {
        _key = key;
        _encrypted = new byte[password.Bytes.Length];
        using var cipher = key.CreateCipher();
        cipher.Encrypt(_nonce, password.Bytes.Span, _encrypted, _tag);
    }

    /// <summary>Null when this computer cannot protect the key. The password is then not kept at all.</summary>
    public static KeptPassword? TryCreate(IKeyGuard guard, Secret password)
    {
        var key = guard.TryCreate();
        if (key is null)
        {
            return null;
        }

        try
        {
            return new KeptPassword(key, password);
        }
        catch (CryptographicException)
        {
            key.Dispose();
            return null;
        }
    }

    /// <summary>The password, for a sign-in. Null when the computer does not give the key back.</summary>
    public Secret? TryRead()
    {
        try
        {
            return Secret.Create(_encrypted.Length, password =>
            {
                using var cipher = _key.CreateCipher();
                cipher.Decrypt(_nonce, _encrypted, _tag, password.Span);
            });
        }
        catch (CryptographicException)
        {
            return null;
        }
    }

    public void Dispose()
    {
        _key.Dispose();
        CryptographicOperations.ZeroMemory(_encrypted);
    }
}
