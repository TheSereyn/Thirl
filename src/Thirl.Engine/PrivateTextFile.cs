using System.Text;

namespace Thirl.Engine;

/// <summary>A text file in Thirl's data folder, which only the user can read.</summary>
/// <param name="dataFolder">The folder.</param>
/// <param name="name">The name of the file.</param>
/// <param name="withoutSecrets">
/// Takes out of a damaged file what the copy of it may not hold. Gets a character for each byte, because the file need
/// not be text.
/// </param>
internal sealed class PrivateTextFile(string dataFolder, string name, Func<string, string>? withoutSecrets = null)
{
    private const UnixFileMode OnlyTheUser = UnixFileMode.UserRead | UnixFileMode.UserWrite;

    private static readonly TimeSpan _lockLimit = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan _lockPause = TimeSpan.FromMilliseconds(20);

    /// <summary>Refuses what is not UTF-8, instead of reading something else than the file says.</summary>
    private static readonly UTF8Encoding _encoding = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    private readonly string _path = Path.Combine(dataFolder, name);
    private readonly Lock _gate = new();

    /// <summary>Completes once every change so far is saved or has failed.</summary>
    private Task _changes = Task.CompletedTask;

    /// <summary>The text of the file, or null when there is none yet.</summary>
    /// <exception cref="IOException">The file cannot be read.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file.</exception>
    /// <exception cref="FormatException">The file is not text.</exception>
    public async Task<string?> ReadAsync(CancellationToken cancellationToken)
    {
        await using var held = await LockAsync(cancellationToken);
        return await ReadLockedAsync(cancellationToken);
    }

    /// <summary>
    /// Changes the text of the file, or leaves it when <paramref name="change"/> returns null. Nobody else
    /// changes the file in between, and a crash leaves the old text or the new one.
    /// </summary>
    /// <param name="change">Gets the text, or null when there is no file yet.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <param name="startAgain">
    /// Whether a file that <paramref name="change"/> cannot read, which it says with a <see cref="FormatException"/>,
    /// makes place for a new one. A copy of each such file stays beside it, with <c>.damaged</c> after its name, or
    /// <c>.damaged-2</c> and so on.
    /// </param>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">The file is damaged, and <paramref name="startAgain"/> is off.</exception>
    public Task ChangeAsync(Func<string?, string?> change, CancellationToken cancellationToken, bool startAgain = false)
    {
        var changing = ChangeLockedAsync(change, startAgain, cancellationToken);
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

    private async Task ChangeLockedAsync(Func<string?, string?> change, bool startAgain, CancellationToken cancellationToken)
    {
        await using var held = await LockAsync(cancellationToken);
        string? text;
        try
        {
            text = change(await ReadLockedAsync(cancellationToken));
        }
        catch (FormatException) when (startAgain)
        {
            text = change(null);
            // A copy, so that a crash before the new text is there leaves the damaged file, and not none.
            var damaged = await File.ReadAllBytesAsync(_path, cancellationToken);
            var copy = withoutSecrets is null ? damaged : Encoding.Latin1.GetBytes(withoutSecrets(Encoding.Latin1.GetString(damaged)));
            await WriteLockedAsync(FreeNameForDamaged(), copy, cancellationToken);
        }

        if (text is not null)
        {
            await WriteLockedAsync(_path, _encoding.GetBytes(text), cancellationToken);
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

    private async Task<string?> ReadLockedAsync(CancellationToken cancellationToken)
    {
        try
        {
            // An editor can have changed who may read it.
            if (!OperatingSystem.IsWindows() && File.GetUnixFileMode(_path) != OnlyTheUser)
            {
                File.SetUnixFileMode(_path, OnlyTheUser);
            }

            return await File.ReadAllTextAsync(_path, _encoding, cancellationToken);
        }
        catch (FileNotFoundException)
        {
            return null;
        }
        catch (DecoderFallbackException error)
        {
            throw new FormatException("The file is not text.", error);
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
