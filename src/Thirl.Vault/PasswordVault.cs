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

    /// <summary>
    /// The passwords that a host refused, by their ids, and how often. The file has them too, but it can be too late or fail.
    /// </summary>
    private readonly Dictionary<string, int> _refused = [];

    /// <summary>What the vault opens with as soon as its file is saved. Null when nothing is on its way.</summary>
    private OpenVault? _next;

    /// <summary>How often the vault was opened.</summary>
    private int _openings;

    /// <summary>How often each password was replaced since Thirl started.</summary>
    private readonly Dictionary<string, int> _replacements = [];

    private OpenVault? _open;
    private TaskCompletionSource _opened = NewSignal();
    private int _isDeriving;
    private bool _isDisposed;

    /// <param name="file">Where it is stored.</param>
    /// <param name="guard">Protects the key while it is open.</param>
    /// <param name="changed">Called when what <see cref="ReadStateAsync"/> or <see cref="ListAsync"/> says can have changed.</param>
    public PasswordVault(IVaultFile file, IKeyGuard guard, Action changed)
        : this(file, guard, changed, KeySettings.Usual)
    {
    }

    /// <param name="file">Where it is stored.</param>
    /// <param name="guard">Protects the key while it is open.</param>
    /// <param name="changed">Called when what <see cref="ReadStateAsync"/> or <see cref="ListAsync"/> says can have changed.</param>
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
            var stored = await ReadStoredAsync(cancellationToken);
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
                var header = SealedVault.CreateHeader(_settings, password, key);
                var bytes = SealedVault.Create(header, key, contents);
                // Before anything is saved, because a vault that cannot be opened here is of no use.
                await OpenAsync(key, header, () => ChangeFileAsync(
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

                await OpenAsync(key, stored.Header.ToArray(), () => Task.CompletedTask);
            }
            finally
            {
                CryptographicOperations.ZeroMemory(key);
            }
        });
    }

    /// <summary>
    /// Puts another master password in the place of the current one, and leaves the vault open. The key of the vault changes as
    /// well, so that an older copy of the file and its master password do not open what is saved from now on.
    /// </summary>
    /// <exception cref="VaultException">Nothing was changed, and the vault still has the current one.</exception>
    public async Task ChangeMasterPasswordAsync(string current, string wanted, CancellationToken cancellationToken)
    {
        var stored = Parse(await ReadAsync(cancellationToken));
        using var oldPassword = MasterPasswordOf(current);
        using var newPassword = MasterPassword.Of(wanted);
        await DeriveAsync(async () =>
        {
            var oldKey = SealedVault.NewKey();
            var newKey = SealedVault.NewKey();
            try
            {
                stored.OpenKey(oldPassword, oldKey);
                var header = SealedVault.CreateHeader(_settings, newPassword, newKey);
                await OpenAsync(newKey, header, () => ChangeFileAsync(
                    bytes =>
                    {
                        // The passwords can have changed in the meantime, but not the master password.
                        var now = Parse(bytes);
                        if (!now.Header.SequenceEqual(stored.Header))
                        {
                            // Closes this vault as well, when it has the earlier key.
                            _ = IsOpen(now);
                            throw new VaultException(VaultProblem.Closed);
                        }

                        using var cipher = new AesGcm(oldKey, AesGcm.TagByteSizes.MaxSize);
                        using var contents = now.OpenContents(cipher);
                        return SealedVault.Create(header, newKey, contents);
                    },
                    cancellationToken));
            }
            finally
            {
                CryptographicOperations.ZeroMemory(oldKey);
                CryptographicOperations.ZeroMemory(newKey);
            }
        });
    }

    /// <summary>Whether a password can have this name.</summary>
    public static bool IsName(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        return VaultContents.IsName(name);
    }

    /// <summary>Saves a password for a host, and returns its id.</summary>
    /// <param name="name">What to call it.</param>
    /// <param name="password">The password.</param>
    /// <param name="host">Where it may be sent.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <param name="keepsName">Whether to refuse a name that another one has. Otherwise this one gets a number after it.</param>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public async Task<string> AddAsync(string name, Secret password, HostPlace host, CancellationToken cancellationToken, bool keepsName = false)
    {
        ArgumentNullException.ThrowIfNull(password);
        var id = "";
        await ChangeAsync(
            contents =>
            {
                if (keepsName && contents.HasName(name))
                {
                    throw new VaultException(VaultProblem.NameTaken);
                }

                id = contents.Add(name, password.Copy(), host);
            },
            cancellationToken);
        _changed();
        return id;
    }

    /// <summary>What there is, without the passwords themselves.</summary>
    /// <exception cref="VaultException">It cannot be read.</exception>
    public async Task<IReadOnlyList<SavedPassword>> ListAsync(CancellationToken cancellationToken)
    {
        var stored = await ReadStoredAsync(cancellationToken);
        using var cipher = CipherFor(stored);
        using var contents = stored.OpenContents(cipher);
        return [.. contents.Entries.Select(entry => new SavedPassword(entry.Id, entry.Name, WasRefused(entry)))];
    }

    /// <summary>Puts another password in the place of a saved one, for all the hosts that use it.</summary>
    /// <returns>Whether it did. Not when something else took the place of that version already.</returns>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public Task<bool> UpdateAsync(SavedPasswordVersion old, Secret password, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(old);
        return ReplaceAsync(old.Id, old, password, cancellationToken);
    }

    /// <summary>Likewise, whatever is there now.</summary>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public Task ReplaceAsync(string id, Secret password, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(id);
        return ReplaceAsync(id, old: null, password, cancellationToken);
    }

    /// <summary>Gives a password another name.</summary>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public async Task RenameAsync(string id, string name, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(id);
        ArgumentNullException.ThrowIfNull(name);
        await ChangeAsync(
            contents =>
            {
                if (contents.Find(id) is not { } entry)
                {
                    throw new VaultException(VaultProblem.UnknownPassword);
                }

                // Its own name in other capitals is free.
                if (contents.HasName(name, exceptId: id))
                {
                    throw new VaultException(VaultProblem.NameTaken);
                }

                contents.Replace(entry with { Name = name });
            },
            cancellationToken);
        _changed();
    }

    private async Task<bool> ReplaceAsync(string id, SavedPasswordVersion? old, Secret password, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(password);
        var isCurrent = false;
        var number = 0;
        var refusals = 0;
        try
        {
            await ChangeAsync(
                contents =>
                {
                    lock (_lock)
                    {
                        isCurrent = old is null || IsCurrent(old);
                        if (!isCurrent)
                        {
                            return;
                        }

                        if (!contents.ChangePassword(id, password.Copy()))
                        {
                            throw new VaultException(VaultProblem.UnknownPassword);
                        }

                        // What a host refuses from now on, or refused a moment ago, was the old one.
                        _replacements[id] = number = _replacements.GetValueOrDefault(id) + 1;
                        _refused.Remove(id, out refusals);
                    }
                },
                cancellationToken);
        }
        catch when (number > 0)
        {
            // The old one is still there, and what hosts say of it counts.
            lock (_lock)
            {
                if (_replacements[id] == number)
                {
                    _replacements[id]--;
                }

                if (refusals > 0)
                {
                    _refused[id] = _refused.GetValueOrDefault(id) + refusals;
                }
            }

            throw;
        }

        _changed();
        return isCurrent;
    }

    /// <summary>Lets a password go to one more host, because the user chose it for that.</summary>
    /// <exception cref="VaultException">Nothing was saved.</exception>
    public Task AllowHostAsync(string id, HostPlace host, CancellationToken cancellationToken)
    {
        return AllowHostAsync(id, host, isRight: false, cancellationToken);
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
    public async Task DeleteAsync(string id, CancellationToken cancellationToken)
    {
        await ChangeAsync(contents => contents.Remove(id), cancellationToken);
        _changed();
    }

    [SuppressMessage("Reliability", "CA2000", Justification = "The caller disposes the password.")]
    public async Task<SavedPasswordAnswer> TakeAsync(string id, HostPlace host, CancellationToken cancellationToken)
    {
        int number;
        lock (_lock)
        {
            // Before the file is read. A refusal of an earlier version is ignored, and one of a later version never is.
            number = _replacements.GetValueOrDefault(id);
        }

        try
        {
            var stored = await ReadStoredAsync(cancellationToken);
            using var cipher = CipherFor(stored);
            using var contents = stored.OpenContents(cipher);
            if (contents.Find(id) is not { } entry)
            {
                return new SavedPasswordAnswer(null, SavedPasswordProblem.Missing);
            }

            var isOtherHost = !entry.Hosts.Contains(host);
            var wasRefused = WasRefused(entry);
            var version = new SavedPasswordVersion(id, entry.Name, number);
            return isOtherHost || wasRefused
                ? new SavedPasswordAnswer(null, Question: new SavedPasswordQuestion(entry.Name, isOtherHost, wasRefused), Version: version)
                : new SavedPasswordAnswer(entry.Password.Copy(), Version: version);
        }
        catch (VaultException error)
        {
            return new SavedPasswordAnswer(null, ProblemOf(error));
        }
    }

    public async Task<SavedPasswordProblem?> AllowAsync(string id, HostPlace host, bool knowsOfRefusal, CancellationToken cancellationToken)
    {
        try
        {
            await AllowHostAsync(id, host, isRight: knowsOfRefusal, cancellationToken);
            return null;
        }
        catch (VaultException error)
        {
            return ProblemOf(error);
        }
    }

    public bool IsCurrent(SavedPasswordVersion version)
    {
        ArgumentNullException.ThrowIfNull(version);
        lock (_lock)
        {
            return _replacements.GetValueOrDefault(version.Id) == version.Number;
        }
    }

    public async Task RefuseAsync(SavedPasswordVersion refused)
    {
        ArgumentNullException.ThrowIfNull(refused);
        var id = refused.Id;
        lock (_lock)
        {
            if (!IsCurrent(refused))
            {
                return;
            }

            _refused[id] = _refused.GetValueOrDefault(id) + 1;
        }

        try
        {
            await ChangeAsync(
                contents =>
                {
                    // Not once the user has said again that it is right.
                    if (contents.Find(id) is { WasRefused: false } entry && WasRefused(entry))
                    {
                        contents.Replace(entry with { WasRefused = true });
                    }
                },
                CancellationToken.None);
        }
        catch (VaultException error)
        {
            // Until Thirl closes, it is known here.
            await Console.Error.WriteLineAsync($"A refused password was not marked in the vault: {error.Message}");
        }

        _changed();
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
            _next?.Key.Dispose();
            _next = null;
        }
    }

    private static SavedPasswordProblem ProblemOf(VaultException error)
    {
        return error.Problem switch
        {
            VaultProblem.Closed => SavedPasswordProblem.Closed,
            VaultProblem.Missing or VaultProblem.UnknownPassword => SavedPasswordProblem.Missing,
            _ => SavedPasswordProblem.Unavailable,
        };
    }

    private bool WasRefused(VaultEntry entry)
    {
        lock (_lock)
        {
            return entry.WasRefused || _refused.ContainsKey(entry.Id);
        }
    }

    /// <param name="id">Which password.</param>
    /// <param name="host">Where it may be sent from now on.</param>
    /// <param name="isRight">Whether the user says so, although a host refused it.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    private async Task AllowHostAsync(string id, HostPlace host, bool isRight, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(id);
        ArgumentNullException.ThrowIfNull(host);
        var refusals = 0;
        await ChangeAsync(
            contents =>
            {
                lock (_lock)
                {
                    refusals = _refused.GetValueOrDefault(id);
                }

                var entry = contents.Find(id) ?? throw new VaultException(VaultProblem.UnknownPassword);
                contents.Replace(entry with
                {
                    Hosts = entry.Hosts.Contains(host) ? entry.Hosts : [.. entry.Hosts, host],
                    WasRefused = entry.WasRefused && !isRight,
                });
            },
            cancellationToken);
        if (isRight)
        {
            lock (_lock)
            {
                // A host can have refused it while the file was written.
                if (_refused.GetValueOrDefault(id) == refusals)
                {
                    _refused.Remove(id);
                }
            }

            _changed();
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
    private async Task OpenAsync(byte[] key, byte[] header, Func<Task> before)
    {
        var guarded = _guard.TryProtect(key) ?? throw new VaultException(VaultProblem.Unprotected);
        var next = new OpenVault(guarded, header);
        lock (_lock)
        {
            _next = next;
        }

        try
        {
            await before();
        }
        catch
        {
            lock (_lock)
            {
                if (_next == next)
                {
                    _next = null;
                    guarded.Dispose();
                }
            }

            throw;
        }

        lock (_lock)
        {
            if (_isDisposed)
            {
                guarded.Dispose();
                return;
            }

            if (_next == next)
            {
                UseNext();
            }
        }

        _changed();
    }

    /// <summary>Opens the vault with the key that is ready for it.</summary>
    private void UseNext()
    {
        lock (_lock)
        {
            _open?.Key.Dispose();
            _open = _next;
            _next = null;
            _openings++;
            _opened.TrySetResult();
        }
    }

    /// <summary>Whether the open vault is this one. Closes it when not, because then its key is of no use.</summary>
    private bool IsOpen(SealedVault stored)
    {
        lock (_lock)
        {
            if (_next is not null && stored.Header.SequenceEqual(_next.Header))
            {
                // It is saved, and whoever does that did not come back from the file yet.
                UseNext();
            }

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

    /// <summary>Reads the vault to use it. Again when it was opened in the meantime, because the file can then have another key.</summary>
    private async Task<SealedVault> ReadStoredAsync(CancellationToken cancellationToken)
    {
        while (true)
        {
            var openings = Openings();
            var stored = Parse(await ReadAsync(cancellationToken));
            if (openings == Openings())
            {
                return stored;
            }
        }
    }

    private int Openings()
    {
        lock (_lock)
        {
            return _openings;
        }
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

/// <summary>What the user may see of a password in the vault.</summary>
/// <param name="Id">What the list of hosts knows it by.</param>
/// <param name="Name">What the user knows it by.</param>
/// <param name="WasRefused">A host refused it, so Thirl asks before it sends it again.</param>
public sealed record SavedPassword(string Id, string Name, bool WasRefused);
