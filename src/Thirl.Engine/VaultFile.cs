using Thirl.Vault;

namespace Thirl.Engine;

/// <summary>The file <c>vault</c> in Thirl's data folder.</summary>
internal sealed class VaultFile(string dataFolder) : IVaultFile, IAsyncDisposable
{
    private readonly PrivateFile _file = new(dataFolder, "vault", IVaultFile.LargestSize);

    public Task<byte[]?> ReadAsync(CancellationToken cancellationToken)
    {
        return _file.ReadAsync(cancellationToken);
    }

    public Task ChangeAsync(Func<byte[]?, byte[]> change, CancellationToken cancellationToken)
    {
        return _file.ChangeAsync(change, cancellationToken);
    }

    /// <summary>Waits for the changes that are under way.</summary>
    public async ValueTask DisposeAsync()
    {
        await _file.WaitForChangesAsync();
    }
}
