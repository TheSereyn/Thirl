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
    /// <summary>Refuses what is not UTF-8, instead of reading something else than the file says.</summary>
    private static readonly UTF8Encoding _encoding = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    private readonly PrivateFile _file = new(dataFolder, name);

    /// <summary>The text of the file, or null when there is none yet.</summary>
    /// <exception cref="IOException">The file cannot be read.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file.</exception>
    /// <exception cref="FormatException">The file is not text.</exception>
    public async Task<string?> ReadAsync(CancellationToken cancellationToken)
    {
        return ToText(await _file.ReadAsync(cancellationToken));
    }

    /// <summary>Changes the text of the file, as <see cref="PrivateFile.ChangeAsync"/> does.</summary>
    /// <param name="change">Gets the text, or null when there is no file yet. Leaves the file when it returns null.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <param name="startAgain">Whether a damaged file makes place for a new one. A copy of it stays beside that.</param>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">The file is damaged, and <paramref name="startAgain"/> is off.</exception>
    public Task ChangeAsync(Func<string?, string?> change, CancellationToken cancellationToken, bool startAgain = false)
    {
        return _file.ChangeAsync(
            content => change(ToText(content)) is { } text ? _encoding.GetBytes(text) : null,
            cancellationToken,
            startAgain ? CopyOfDamaged : null);
    }

    /// <summary>Waits for the changes that are under way, so that closing Thirl right after one does not lose it.</summary>
    public Task WaitForChangesAsync()
    {
        return _file.WaitForChangesAsync();
    }

    private static string? ToText(byte[]? content)
    {
        if (content is null)
        {
            return null;
        }

        try
        {
            using var reader = new StreamReader(new MemoryStream(content), _encoding);
            return reader.ReadToEnd();
        }
        catch (DecoderFallbackException error)
        {
            throw new FormatException("The file is not text.", error);
        }
    }

    private byte[] CopyOfDamaged(byte[] damaged)
    {
        return withoutSecrets is null ? damaged : Encoding.Latin1.GetBytes(withoutSecrets(Encoding.Latin1.GetString(damaged)));
    }
}
