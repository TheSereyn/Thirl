using System.Text;
using Thirl.Sessions;

namespace Thirl.Engine;

/// <summary>The file <c>known_hosts</c> in Thirl's data folder, which only the user can read.</summary>
internal sealed class TrustedHostsFile(string dataFolder) : ITrustedHostsFile
{
    /// <summary>Refuses what is not UTF-8, instead of reading something else than the file says.</summary>
    private static readonly UTF8Encoding _encoding = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    private readonly string _path = Path.Combine(dataFolder, "known_hosts");

    public async Task<string> ReadAsync(CancellationToken cancellationToken)
    {
        try
        {
            return await File.ReadAllTextAsync(_path, _encoding, cancellationToken);
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException)
        {
            return "";
        }
        catch (DecoderFallbackException error)
        {
            throw new IOException("The file is not text.", error);
        }
    }

    public async Task WriteAsync(string text, CancellationToken cancellationToken)
    {
        // Written beside it first, so that a crash cannot leave half a file.
        var temporary = $"{_path}.{Guid.NewGuid():N}";
        try
        {
            await WriteNewAsync(temporary, text, cancellationToken);
            File.Move(temporary, _path, overwrite: true);
        }
        finally
        {
            File.Delete(temporary);
        }
    }

    private async Task WriteNewAsync(string path, string text, CancellationToken cancellationToken)
    {
        var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write };
        if (!OperatingSystem.IsWindows())
        {
            options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        }

        // On Windows the file has the access rights of the folder, which is in the user's profile.
        Directory.CreateDirectory(dataFolder);
        await using var stream = new FileStream(path, options);
        await stream.WriteAsync(_encoding.GetBytes(text), cancellationToken);
        await stream.FlushAsync(cancellationToken);
        RandomAccess.FlushToDisk(stream.SafeFileHandle);
    }
}
