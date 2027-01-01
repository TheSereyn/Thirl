namespace Thirl.Engine;

/// <summary>A file in Thirl's data folder, which only the user can read.</summary>
/// <param name="dataFolder">The folder.</param>
/// <param name="name">The name of the file.</param>
/// <param name="largest">How many bytes it can have. A larger one counts as damaged, and is not read.</param>
internal sealed class PrivateFile(string dataFolder, string name, long largest = long.MaxValue)
{
    private const UnixFileMode OnlyTheUser = UnixFileMode.UserRead | UnixFileMode.UserWrite;

    private static readonly TimeSpan _lockLimit = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan _lockPause = TimeSpan.FromMilliseconds(20);

    private readonly string _path = Path.Combine(dataFolder, name);
    private readonly Lock _gate = new();

    /// <summary>Completes once every change so far is saved or has failed.</summary>
    private Task _changes = Task.CompletedTask;

    /// <summary>What is in the file, or null when there is none yet.</summary>
    /// <exception cref="IOException">The file cannot be read.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file.</exception>
    /// <exception cref="FormatException">The file is too large.</exception>
    public async Task<byte[]?> ReadAsync(CancellationToken cancellationToken)
    {
        await using var held = await LockAsync(cancellationToken);
        return await ReadLockedAsync(cancellationToken);
    }

    /// <summary>
    /// Changes what is in the file, or leaves it when <paramref name="change"/> returns null. Nobody else
    /// changes the file in between, and a crash leaves the old content or the new one.
    /// </summary>
    /// <param name="change">Gets the content, or null when there is no file yet.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <param name="copyOfDamaged">
    /// With this, a file that <paramref name="change"/> cannot read, which it says with a <see cref="FormatException"/>,
    /// makes place for a new one. What this makes of each such file stays beside it, with <c>.damaged</c> after its name,
    /// or <c>.damaged-2</c> and so on.
    /// </param>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">The file is damaged, and there is no <paramref name="copyOfDamaged"/>.</exception>
    public Task ChangeAsync(Func<byte[]?, byte[]?> change, CancellationToken cancellationToken, Func<byte[], byte[]>? copyOfDamaged = null)
    {
        var changing = ChangeLockedAsync(change, copyOfDamaged, cancellationToken);
        lock (_gate)
        {
            _changes = Task.WhenAll(_changes, changing);
        }

        return changing;
    }

    /// <summary>Waits for the changes that are under way, so that closing Thirl right after one does not lose it.</summary>
    public async Task WaitForChangesAsync()
    {
        // Whoever asked for a change already knows that it failed.
        await _changes.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
    }

    private async Task ChangeLockedAsync(Func<byte[]?, byte[]?> change, Func<byte[], byte[]>? copyOfDamaged, CancellationToken cancellationToken)
    {
        await using var held = await LockAsync(cancellationToken);
        var content = await ReadLockedAsync(cancellationToken);
        byte[]? changed;
        try
        {
            changed = change(content);
        }
        catch (FormatException) when (copyOfDamaged is not null && content is not null)
        {
            changed = change(null);
            // A copy, so that a crash before the new content is there leaves the damaged file, and not none.
            await WriteLockedAsync(FreeNameForDamaged(), copyOfDamaged(content), cancellationToken);
        }

        if (changed is not null)
        {
            await WriteLockedAsync(_path, changed, cancellationToken);
        }
    }

    /// <summary>Not that of an older copy, which can hold more than this one.</summary>
    private string FreeNameForDamaged()
    {
        var first = _path + ".damaged";
        return Enumerable.Range(2, int.MaxValue - 2).Select(number => $"{first}-{number}").Prepend(first).First(path => !File.Exists(path));
    }

    /// <summary>
    /// Waits until no other session or running copy of Thirl uses the file. The lock is on a file beside it,
    /// because the file itself is replaced, and that file stays.
    /// </summary>
    private async Task<FileStream> LockAsync(CancellationToken cancellationToken)
    {
        Directory.CreateDirectory(dataFolder);
        var options = Private(new FileStreamOptions { Mode = FileMode.OpenOrCreate, Access = FileAccess.ReadWrite, Share = FileShare.None });
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(_lockLimit);
        while (true)
        {
            try
            {
                return new FileStream(_path + ".lock", options);
            }
            catch (IOException) when (!limit.IsCancellationRequested)
            {
                await Task.Delay(_lockPause, cancellationToken);
            }
        }
    }

    private async Task<byte[]?> ReadLockedAsync(CancellationToken cancellationToken)
    {
        try
        {
            // An editor can have changed who may read it.
            if (!OperatingSystem.IsWindows() && File.GetUnixFileMode(_path) != OnlyTheUser)
            {
                File.SetUnixFileMode(_path, OnlyTheUser);
            }

            await using var stream = new FileStream(_path, FileMode.Open, FileAccess.Read);
            if (stream.Length > largest)
            {
                throw new FormatException("The file is too large.");
            }

            var content = new byte[stream.Length];
            await stream.ReadExactlyAsync(content, cancellationToken);
            return content;
        }
        catch (FileNotFoundException)
        {
            return null;
        }
    }

    private async Task WriteLockedAsync(string path, byte[] content, CancellationToken cancellationToken)
    {
        // Written beside it first, so that a crash cannot leave half a file.
        var temporary = $"{_path}.{Guid.NewGuid():N}";
        try
        {
            var options = Private(new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write });
            await using (var stream = new FileStream(temporary, options))
            {
                await stream.WriteAsync(content, cancellationToken);
                await stream.FlushAsync(cancellationToken);
                RandomAccess.FlushToDisk(stream.SafeFileHandle);
            }

            File.Move(temporary, path, overwrite: true);
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    /// <summary>On Windows a file has the access rights of its folder, which is in the user's profile.</summary>
    private static FileStreamOptions Private(FileStreamOptions options)
    {
        if (!OperatingSystem.IsWindows())
        {
            options.UnixCreateMode = OnlyTheUser;
        }

        return options;
    }
}
