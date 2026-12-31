using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using Thirl.Sessions;

namespace Thirl.Vault;

/// <summary>
/// The user's saved passwords, in one encrypted file. It stays open until it is disposed. Every use reads the file again,
/// so that two running copies of Thirl do not undo each other's changes, and so that only what is needed is decrypted.
/// </summary>
public sealed class PasswordVault : ISavedPasswords, IDisposable
{
    private readonly IVaultFile _file;
    private readonly IKeyGuard _guard;
    private readonly Action _changed;
    private readonly KeySettings _settings;
    private readonly Lock _lock = new();
    private OpenVault? _open;
    private TaskCompletionSource _opened = NewSignal();
    private int _isDeriving;
    private bool _isDisposed;

    /// <param name="file">Where it is stored.</param>
    /// <param name="guard">Protects the key while it is open.</param>
    /// <param name="changed">Called when what <see cref="ReadStateAsync"/> says can have changed.</param>
    public PasswordVault(IVaultFile file, IKeyGuard guard, Action changed)
        : this(file, guard, changed, KeySettings.Usual)
    {
    }

    /// <param name="file">Where it is stored.</param>
    /// <param name="guard">Protects the key while it is open.</param>
    /// <param name="changed">Called when what <see cref="ReadStateAsync"/> says can have changed.</param>
    /// <param name="settings">For a new vault, when the usual ones are too slow for a test.</param>
    internal PasswordVault(IVaultFile file, IKeyGuard guard, Action changed, KeySettings settings)
    {
        _file = file;
        _guard = guard;
        _changed = changed;
        _settings = settings;
    }

    /// <summary>What the user can do with it now. A vault that is open can still have damaged contents.</summary>
    public async Task<VaultState> ReadStateAsync(CancellationToken cancellationToken)
    {
        try
        {
            var stored = Parse(await ReadAsync(cancellationToken));
            return IsOpen(stored) ? VaultState.Open : VaultState.Closed;
        }
        catch (VaultException error)
        {
            return error.Problem switch
            {
                VaultProblem.Missing => VaultState.None,
                VaultProblem.Newer => VaultState.Newer,
                VaultProblem.Unavailable => VaultState.Unavailable,
                _ => VaultState.Damaged,
            };
        }
    }

    /// <summary>Makes an empty vault, and opens it. Never in the place of another file, whatever that is.</summary>
    /// <exception cref="VaultException">It cannot be made.</exception>
    public async Task CreateAsync(string masterPassword, CancellationToken cancellationToken)
    {
        // Before the slow part. It is checked again when the file is locked.
        CheckNothingThere(await ReadAsync(cancellationToken));
        using var password = MasterPassword.Of(masterPassword);
        await DeriveAsync(async () =>
        {
            var key = SealedVault.NewKey();
            try
            {
                using var contents = new VaultContents();
                var bytes = SealedVault.Create(_settings, password, key, contents);
                // Before anything is saved, because a vault that cannot be opened here is of no use.
                await OpenAsync(key, bytes, () => ChangeFileAsync(
                    stored =>
                    {
                        CheckNothingThere(stored);
                        return bytes;
                    },
                    cancellationToken));
            }
            finally
            {
                CryptographicOperations.ZeroMemory(key);
            }
        });
    }

    /// <summary>Opens the vault until this is disposed.</summary>
    /// <exception cref="VaultException">It stays closed.</exception>
    public async Task UnlockAsync(string masterPassword, CancellationToken cancellationToken)
    {
        var bytes = await ReadAsync(cancellationToken);
        var stored = Parse(bytes);
        using var password = MasterPasswordOf(masterPassword);
        await DeriveAsync(async () =>
        {
            var key = SealedVault.NewKey();
            try
            {
                stored.OpenKey(password, key);
                using (var cipher = new AesGcm(key, AesGcm.TagByteSizes.MaxSize))
                {
                    using var check = stored.OpenContents(cipher);
                }

                await OpenAsync(key, bytes!, () => Task.CompletedTask); // It was parsed.
            }
            finally
            {
                CryptographicOperations.ZeroMemory(key);
            }
        });
    }

    /// <summary>Saves a password for a host, and returns its id. It can get another name, when there is one with this name.</summary>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public async Task<string> AddAsync(string name, Secret password, HostPlace host, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(password);
        var id = "";
        await ChangeAsync(contents => id = contents.Add(name, password.Copy(), host), cancellationToken);
        return id;
    }

    /// <summary>Lets a password go to the new address of a saved host, but only when it could go to the old one.</summary>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public Task MoveHostAsync(string id, HostPlace from, HostPlace to, CancellationToken cancellationToken)
    {
        return ChangeAsync(
            contents =>
            {
                if (contents.Find(id) is { } entry && entry.Hosts.Contains(from) && !entry.Hosts.Contains(to))
                {
                    // The old address stays, because another saved host can have it.
                    contents.Replace(entry with { Hosts = [.. entry.Hosts, to] });
                }
            },
            cancellationToken);
    }

    /// <summary>Deletes a password, if it is there.</summary>
    /// <exception cref="VaultException">Nothing was deleted.</exception>
    public Task DeleteAsync(string id, CancellationToken cancellationToken)
    {
        return ChangeAsync(contents => contents.Remove(id), cancellationToken);
    }

    [SuppressMessage("Reliability", "CA2000", Justification = "The caller disposes the password.")]
    public async Task<SavedPasswordAnswer> TakeAsync(string id, HostPlace host, CancellationToken cancellationToken)
    {
        try
        {
            var stored = Parse(await ReadAsync(cancellationToken));
            using var cipher = CipherFor(stored);
            using var contents = stored.OpenContents(cipher);
            return contents.Find(id) is not { } entry ? new SavedPasswordAnswer(null, SavedPasswordProblem.Missing)
                : !entry.Hosts.Contains(host) ? new SavedPasswordAnswer(null, SavedPasswordProblem.OtherHost)
                : new SavedPasswordAnswer(entry.Password.Copy());
        }
        catch (VaultException error)
        {
            return new SavedPasswordAnswer(null, error.Problem switch
            {
                VaultProblem.Closed => SavedPasswordProblem.Closed,
                VaultProblem.Missing => SavedPasswordProblem.Missing,
                _ => SavedPasswordProblem.Unavailable,
            });
        }
    }

    public Task WaitUntilOpenAsync(CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            return _opened.Task.WaitAsync(cancellationToken);
        }
    }

    public void Dispose()
    {
        lock (_lock)
        {
            _isDisposed = true;
            _open?.Key.Dispose();
            _open = null;
        }
    }

    private static TaskCompletionSource NewSignal()
    {
        return new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    private static SealedVault Parse(byte[]? bytes)
    {
        return SealedVault.Parse(bytes ?? throw new VaultException(VaultProblem.Missing));
    }

    private static void CheckNothingThere(byte[]? bytes)
    {
        if (bytes is not null)
        {
            // Says that it is damaged or newer, when it is.
            SealedVault.Parse(bytes);
            throw new VaultException(VaultProblem.AlreadyThere);
        }
    }

    /// <summary>One that is too short for a new vault is only a wrong one here.</summary>
    private static MasterPassword MasterPasswordOf(string typed)
    {
        try
        {
            return MasterPassword.Of(typed);
        }
        catch (VaultException error) when (error.Problem == VaultProblem.MasterPasswordTooShort)
        {
            throw new VaultException(VaultProblem.WrongMasterPassword, error);
        }
    }

    /// <summary>Does the slow work with a master password, away from the caller and never twice at the same time.</summary>
    private async Task DeriveAsync(Func<Task> work)
    {
        if (Interlocked.Exchange(ref _isDeriving, 1) != 0)
        {
            throw new VaultException(VaultProblem.Busy);
        }

        try
        {
            await Task.Run(work);
        }
        finally
        {
            // It took hundreds of megabytes, which .NET would hold for long after.
            GC.Collect();
            Volatile.Write(ref _isDeriving, 0);
        }
    }

    /// <summary>Protects the key, does what has to come before the vault is open, and opens it.</summary>
    private async Task OpenAsync(byte[] key, byte[] bytes, Func<Task> before)
    {
        var guarded = _guard.TryProtect(key) ?? throw new VaultException(VaultProblem.Unprotected);
        try
        {
            await before();
        }
        catch
        {
            guarded.Dispose();
            throw;
        }

        lock (_lock)
        {
            if (_isDisposed)
            {
                guarded.Dispose();
                return;
            }

            _open?.Key.Dispose();
            _open = new OpenVault(guarded, bytes[..SealedVault.HeaderSize]);
            _opened.TrySetResult();
        }

        _changed();
    }

    /// <summary>Whether the open vault is this one. Closes it when not, because then its key is of no use.</summary>
    private bool IsOpen(SealedVault stored)
    {
        lock (_lock)
        {
            if (_open is null)
            {
                return false;
            }

            if (stored.Header.SequenceEqual(_open.Header))
            {
                return true;
            }

            Close();
        }

        _changed();
        return false;
    }

    private void Close()
    {
        lock (_lock)
        {
            _open?.Key.Dispose();
            _open = null;
            _opened = NewSignal();
        }
    }

    private AesGcm CipherFor(SealedVault stored)
    {
        var isOpen = IsOpen(stored);
        CryptographicException closed;
        lock (_lock)
        {
            try
            {
                return isOpen && _open is not null ? _open.Key.CreateCipher() : throw new VaultException(VaultProblem.Closed);
            }
            catch (CryptographicException error)
            {
                // The computer did not give the key back.
                Close();
                closed = error;
            }
        }

        _changed();
        throw new VaultException(VaultProblem.Closed, closed);
    }

    private Task ChangeAsync(Action<VaultContents> change, CancellationToken cancellationToken)
    {
        return ChangeFileAsync(
            bytes =>
            {
                var stored = Parse(bytes);
                using var cipher = CipherFor(stored);
                using var contents = stored.OpenContents(cipher);
                change(contents);
                return stored.With(contents, cipher);
            },
            cancellationToken);
    }

    private Task<byte[]?> ReadAsync(CancellationToken cancellationToken)
    {
        return WithFileAsync(() => _file.ReadAsync(cancellationToken));
    }

    private async Task ChangeFileAsync(Func<byte[]?, byte[]> change, CancellationToken cancellationToken)
    {
        await WithFileAsync(async () =>
        {
            await _file.ChangeAsync(change, cancellationToken);
            return true;
        });
    }

    private static async Task<T> WithFileAsync<T>(Func<Task<T>> use)
    {
        try
        {
            return await use();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            throw new VaultException(VaultProblem.Unavailable, error);
        }
        catch (FormatException error)
        {
            throw new VaultException(VaultProblem.Damaged, error);
        }
    }

    /// <param name="Key">The key of the contents.</param>
    /// <param name="Header">The start of the file that it belongs to.</param>
    private sealed record OpenVault(IGuardedKey Key, byte[] Header);
}
