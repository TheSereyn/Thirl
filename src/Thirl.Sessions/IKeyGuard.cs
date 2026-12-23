using System.Security.Cryptography;

namespace Thirl.Sessions;

/// <summary>Keeps keys where a memory dump, a swap file or another program does not show them.</summary>
public interface IKeyGuard
{
    /// <summary>Makes a new random key. Null when this computer cannot protect one.</summary>
    IGuardedKey? TryCreate();
}

/// <summary>One random key of 256 bits. Overwritten when it is disposed.</summary>
public interface IGuardedKey : IDisposable
{
    /// <summary>A cipher with this key, to use at once and dispose.</summary>
    /// <exception cref="CryptographicException">The key is gone, or the computer does not give it back.</exception>
    AesGcm CreateCipher();
}
