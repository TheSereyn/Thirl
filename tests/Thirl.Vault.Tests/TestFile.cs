namespace Thirl.Vault.Tests;

/// <summary>A vault file in memory, that two vaults can share as two running copies of Thirl do.</summary>
internal sealed class TestFile : IVaultFile, IDisposable
{
    private readonly SemaphoreSlim _lock = new(1);

    public byte[]? Bytes { get; set; }

    /// <summary>What goes wrong when it is written, as with a full disk.</summary>
    public Exception? WriteFailure { get; set; }

    public Exception? ReadFailure { get; set; }

    /// <summary>What another copy of Thirl does between a look at the file and the change of it.</summary>
    public Action? BeforeChange { get; set; }

    /// <summary>What happens while it is written.</summary>
    public Action? WhileWriting { get; set; }

    /// <summary>What happens once it is written, before whoever wrote it goes on.</summary>
    public Action? AfterWriting { get; set; }

    public Task<byte[]?> ReadAsync(CancellationToken cancellationToken)
    {
        return ReadFailure is null ? Task.FromResult(Bytes?.ToArray()) : Task.FromException<byte[]?>(ReadFailure);
    }

    public async Task ChangeAsync(Func<byte[]?, byte[]> change, CancellationToken cancellationToken)
    {
        await _lock.WaitAsync(cancellationToken);
        try
        {
            BeforeChange?.Invoke();
            var changed = change(await ReadAsync(cancellationToken));
            WhileWriting?.Invoke();
            Bytes = WriteFailure is null ? changed : throw WriteFailure;
            AfterWriting?.Invoke();
        }
        finally
        {
            _lock.Release();
        }
    }

    public void Dispose()
    {
        _lock.Dispose();
    }
}
