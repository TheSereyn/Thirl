using System.Buffers.Binary;
using System.Security.Cryptography;
using Thirl.Sessions;

namespace Thirl.Vault;

/// <summary>The bytes of a vault file, still encrypted. docs/vault-format.md says what is where.</summary>
internal sealed class SealedVault
{
    /// <summary>What an open vault remembers, to see whether the file is still the one that it opened.</summary>
    public const int HeaderSize = 98;

    private const ushort Version = 1;
    private const int NonceSize = 12;
    private const int TagSize = 16;
    private const int SaltSize = 16;
    private const int VersionAt = 8;
    private const int SettingsAt = 10;
    private const int SaltAt = 22;
    private const int KeyNonceAt = 38;
    private const int KeyAt = 50;
    private const int KeyTagAt = 82;
    private const int ContentsAt = HeaderSize + NonceSize;

    private readonly byte[] _file;

    private SealedVault(byte[] file)
    {
        _file = file;
        Settings = new KeySettings(ReadNumber(file, SettingsAt), ReadNumber(file, SettingsAt + 4), ReadNumber(file, SettingsAt + 8));
    }

    private static ReadOnlySpan<byte> Magic => "THIRLVLT"u8;

    public KeySettings Settings { get; }

    public ReadOnlySpan<byte> Salt => _file.AsSpan(SaltAt, SaltSize);

    /// <summary>Everything before the contents. It stays the same as long as the master password does.</summary>
    public ReadOnlySpan<byte> Header => _file.AsSpan(0, HeaderSize);

    /// <exception cref="VaultException">The file is damaged, or from a newer Thirl.</exception>
    public static SealedVault Parse(byte[] file)
    {
        if (file.Length < SettingsAt || !file.AsSpan().StartsWith(Magic))
        {
            throw new VaultException(VaultProblem.Damaged);
        }

        var version = BinaryPrimitives.ReadUInt16BigEndian(file.AsSpan(VersionAt));
        if (version > Version)
        {
            throw new VaultException(VaultProblem.Newer);
        }

        if (version != Version || file.Length < ContentsAt + TagSize)
        {
            throw new VaultException(VaultProblem.Damaged);
        }

        var vault = new SealedVault(file);
        return vault.Settings.IsAllowed ? vault : throw new VaultException(VaultProblem.Damaged);
    }

    /// <summary>Makes the start of a vault with a key of its own. This is the slow part.</summary>
    /// <param name="settings">How the master password becomes a key.</param>
    /// <param name="masterPassword">The master password.</param>
    /// <param name="vaultKey">Gets the new key of the vault.</param>
    public static byte[] CreateHeader(KeySettings settings, MasterPassword masterPassword, byte[] vaultKey)
    {
        var header = new byte[HeaderSize];
        Magic.CopyTo(header);
        BinaryPrimitives.WriteUInt16BigEndian(header.AsSpan(VersionAt), Version);
        BinaryPrimitives.WriteUInt32BigEndian(header.AsSpan(SettingsAt), settings.MemoryKiB);
        BinaryPrimitives.WriteUInt32BigEndian(header.AsSpan(SettingsAt + 4), settings.Passes);
        BinaryPrimitives.WriteUInt32BigEndian(header.AsSpan(SettingsAt + 8), settings.Lanes);
        RandomNumberGenerator.Fill(header.AsSpan(SaltAt, SaltSize + NonceSize));
        RandomNumberGenerator.Fill(vaultKey);
        var passwordKey = NewKey();
        try
        {
            masterPassword.DeriveKey(settings, header.AsSpan(SaltAt, SaltSize), passwordKey);
            using var keyCipher = new AesGcm(passwordKey, TagSize);
            keyCipher.Encrypt(header.AsSpan(KeyNonceAt, NonceSize), vaultKey, header.AsSpan(KeyAt, vaultKey.Length), header.AsSpan(KeyTagAt, TagSize), header.AsSpan(0, KeyNonceAt));
        }
        finally
        {
            CryptographicOperations.ZeroMemory(passwordKey);
        }

        return header;
    }

    /// <summary>Makes a vault.</summary>
    /// <param name="header">From <see cref="CreateHeader"/>.</param>
    /// <param name="vaultKey">Likewise.</param>
    /// <param name="contents">What it holds.</param>
    public static byte[] Create(byte[] header, byte[] vaultKey, VaultContents contents)
    {
        using var cipher = new AesGcm(vaultKey, TagSize);
        return Seal(header, cipher, contents);
    }

    /// <summary>Memory for a key that does not move, so that overwriting it leaves no copy.</summary>
    public static byte[] NewKey()
    {
        return GC.AllocateArray<byte>(MasterPassword.KeySize, pinned: true);
    }

    /// <exception cref="VaultException">The master password is not that of this file.</exception>
    public void OpenKey(MasterPassword masterPassword, byte[] vaultKey)
    {
        var passwordKey = NewKey();
        try
        {
            masterPassword.DeriveKey(Settings, Salt, passwordKey);
            using var cipher = new AesGcm(passwordKey, TagSize);
            cipher.Decrypt(_file.AsSpan(KeyNonceAt, NonceSize), _file.AsSpan(KeyAt, vaultKey.Length), _file.AsSpan(KeyTagAt, TagSize), vaultKey, _file.AsSpan(0, KeyNonceAt));
        }
        catch (AuthenticationTagMismatchException error)
        {
            throw new VaultException(VaultProblem.WrongMasterPassword, error);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(passwordKey);
        }
    }

    /// <summary>Decrypts and checks everything in it. The caller disposes that.</summary>
    /// <exception cref="VaultException">The file is damaged.</exception>
    public VaultContents OpenContents(AesGcm cipher)
    {
        var encrypted = _file.AsSpan(ContentsAt..^TagSize);
        try
        {
            using var json = Secret.Create(encrypted.Length, memory => cipher.Decrypt(
                _file.AsSpan(HeaderSize, NonceSize), _file.AsSpan(ContentsAt..^TagSize), _file.AsSpan(^TagSize..), memory.Span, Header));
            return VaultContents.Parse(json.Bytes.Span);
        }
        catch (Exception error) when (error is AuthenticationTagMismatchException or FormatException)
        {
            throw new VaultException(VaultProblem.Damaged, error);
        }
    }

    /// <summary>The file with other contents.</summary>
    /// <exception cref="VaultException">It would be too large.</exception>
    public byte[] With(VaultContents contents, AesGcm cipher)
    {
        return Seal(Header, cipher, contents);
    }

    /// <summary>Puts a vault together, and reads it back. So no file is ever saved that Thirl then refuses to open.</summary>
    private static byte[] Seal(ReadOnlySpan<byte> header, AesGcm cipher, VaultContents contents)
    {
        using var json = contents.Write();
        var size = ContentsAt + json.Bytes.Length + TagSize;
        if (size > IVaultFile.LargestSize)
        {
            throw new VaultException(VaultProblem.Full);
        }

        var file = new byte[size];
        header.CopyTo(file);
        var nonce = file.AsSpan(HeaderSize, NonceSize);
        RandomNumberGenerator.Fill(nonce);
        cipher.Encrypt(nonce, json.Bytes.Span, file.AsSpan(ContentsAt..^TagSize), file.AsSpan(^TagSize..), header);
        using var check = Parse(file).OpenContents(cipher);
        return file;
    }

    private static uint ReadNumber(byte[] file, int at)
    {
        return BinaryPrimitives.ReadUInt32BigEndian(file.AsSpan(at));
    }
}
