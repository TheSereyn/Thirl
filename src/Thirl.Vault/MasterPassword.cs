using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Org.BouncyCastle.Crypto.Generators;
using Org.BouncyCastle.Crypto.Parameters;
using Thirl.Sessions;

namespace Thirl.Vault;

/// <summary>The password that protects the vault, for the moment that it is needed.</summary>
internal sealed class MasterPassword : IDisposable
{
    public const int FewestCharacters = 12;
    public const int KeySize = 32;

    /// <summary>In UTF-16.</summary>
    private const int LongestText = 1024;

    private readonly Secret _text;

    private MasterPassword(Secret text)
    {
        _text = text;
    }

    /// <summary>Takes what the user typed, in the form that is the same on every system.</summary>
    /// <exception cref="VaultException">It cannot be the master password of a vault.</exception>
    public static MasterPassword Of(string typed)
    {
        ArgumentNullException.ThrowIfNull(typed);
        string text;
        try
        {
            text = typed.Length <= LongestText ? typed.Normalize(NormalizationForm.FormC) : throw new VaultException(VaultProblem.WrongMasterPassword);
        }
        catch (ArgumentException error)
        {
            // Half a character. Without this it would become another one, so that two passwords could be the same.
            throw new VaultException(VaultProblem.WrongMasterPassword, error);
        }

        return text.EnumerateRunes().Count() < FewestCharacters
            ? throw new VaultException(VaultProblem.MasterPasswordTooShort)
            : new MasterPassword(Secret.Of(text));
    }

    /// <summary>Works out the key. This takes a while and much memory, on purpose.</summary>
    /// <exception cref="VaultException">There is not enough memory.</exception>
    public void DeriveKey(KeySettings settings, ReadOnlySpan<byte> salt, byte[] key)
    {
        try
        {
            var parameters = new Argon2Parameters.Builder(Argon2Parameters.Argon2id)
                .WithVersion(Argon2Parameters.Version13)
                .WithMemoryAsKB((int)settings.MemoryKiB)
                .WithIterations((int)settings.Passes)
                .WithParallelism((int)settings.Lanes)
                .WithSalt(salt.ToArray())
                .Build();
            var generator = new Argon2BytesGenerator(Task.Factory);
            generator.Init(parameters);
            generator.GenerateBytes(MemoryMarshal.TryGetArray(_text.Bytes, out var text) ? text.Array : throw new InvalidOperationException("The text is not in an array."), key);
        }
        catch (Exception error) when (error is OutOfMemoryException or AggregateException { InnerException: OutOfMemoryException })
        {
            CryptographicOperations.ZeroMemory(key);
            throw new VaultException(VaultProblem.NotEnoughMemory, error);
        }
    }

    public void Dispose()
    {
        _text.Dispose();
    }
}
