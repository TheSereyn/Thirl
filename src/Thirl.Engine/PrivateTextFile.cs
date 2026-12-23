using System.Text;

namespace Thirl.Engine;

/// <summary>A text file in Thirl's data folder, which only the user can read.</summary>
internal sealed class PrivateTextFile(string dataFolder, string name)
{
    private const UnixFileMode OnlyTheUser = UnixFileMode.UserRead | UnixFileMode.UserWrite;

    private static readonly TimeSpan _lockLimit = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan _lockPause = TimeSpan.FromMilliseconds(20);

    /// <summary>Refuses what is not UTF-8, instead of reading something else than the file says.</summary>
    private static readonly UTF8Encoding _encoding = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    private readonly string _path = Path.Combine(dataFolder, name);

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
    /// makes place for a new one. A copy of the last such file stays beside it, with <c>.damaged</c> after its name.
    /// </param>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">The file is damaged, and <paramref name="startAgain"/> is off.</exception>
    public async Task ChangeAsync(Func<string?, string?> change, CancellationToken cancellationToken, bool startAgain = false)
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
            File.Copy(_path, _path + ".damaged", overwrite: true);
        }

        if (text is not null)
        {
            await WriteLockedAsync(text, cancellationToken);
        }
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

    private async Task WriteLockedAsync(string text, CancellationToken cancellationToken)
    {
        // Written beside it first, so that a crash cannot leave half a file.
        var temporary = $"{_path}.{Guid.NewGuid():N}";
        try
        {
            var options = Private(new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write });
            await using (var stream = new FileStream(temporary, options))
            {
                await stream.WriteAsync(_encoding.GetBytes(text), cancellationToken);
                await stream.FlushAsync(cancellationToken);
                RandomAccess.FlushToDisk(stream.SafeFileHandle);
            }

            File.Move(temporary, _path, overwrite: true);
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
