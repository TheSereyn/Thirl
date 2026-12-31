namespace Thirl.Vault;

/// <summary>Where the vault is stored.</summary>
public interface IVaultFile
{
    /// <summary>The largest vault, in bytes.</summary>
    public const int LargestSize = 16 * 1024 * 1024;

    /// <summary>The bytes of the vault, or null when there is none.</summary>
    /// <exception cref="IOException">The file cannot be read.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file.</exception>
    /// <exception cref="FormatException">It is larger than <see cref="LargestSize"/>.</exception>
    Task<byte[]?> ReadAsync(CancellationToken cancellationToken);

    /// <summary>Replaces the vault as a whole or not at all, while nobody else can.</summary>
    /// <param name="change">Gets the bytes, or null when there is no vault, and returns the new ones. Nothing changes when it throws.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">It is larger than <see cref="LargestSize"/>.</exception>
    Task ChangeAsync(Func<byte[]?, byte[]> change, CancellationToken cancellationToken);
}
