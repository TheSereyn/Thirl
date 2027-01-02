using System.Diagnostics.CodeAnalysis;
using System.Security.Cryptography;
using System.Text;
using Renci.SshNet;
using Renci.SshNet.Common;
using Renci.SshNet.Security;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>A private key that was read from a file, for one sign-in.</summary>
internal sealed class KeyFile : IPrivateKeySource, IDisposable
{
    /// <summary>Several times the size of the largest key that OpenSSH makes, so that another file is not read to its end.</summary>
    private const int LongestFile = 64 * 1024;

    private readonly PrivateKeyFile _file;
    private readonly Sha1RsaSignature? _older;

    private KeyFile(PrivateKeyFile file, bool allowsOlder)
    {
        _file = file;
        if (file.Key is not RsaKey rsa)
        {
            HostKeyAlgorithms = file.HostKeyAlgorithms;
            return;
        }

        // SSH.NET would offer the one with SHA-1 first, and to every host.
        HostAlgorithm[] newer = [.. file.HostKeyAlgorithms.Where(algorithm => algorithm.Name != Algorithms.RsaWithSha1)];
        _older = allowsOlder ? new Sha1RsaSignature(rsa) : null;
        HostKeyAlgorithms = _older is null ? newer : [.. newer, new KeyHostAlgorithm(Algorithms.RsaWithSha1, rsa, _older)];
    }

    /// <summary>The ways to sign with the key, best first.</summary>
    public IReadOnlyCollection<HostAlgorithm> HostKeyAlgorithms { get; }

    /// <summary>It signed something with SHA-1, which it only does when the host took nothing better.</summary>
    public bool HasUsedSha1 => _older?.HasSigned == true;

    /// <summary>Reads a key, and asks for its passphrase if it has one, until that opens it.</summary>
    /// <param name="path">Where the file is.</param>
    /// <param name="allowsOlder">Whether the key may sign with SHA-1, if it is an RSA key.</param>
    /// <param name="askPassphrase">Gives the passphrase. True when the last one was wrong.</param>
    /// <param name="limit">The time to read the file.</param>
    /// <param name="cancellationToken">Stops the wait for any of it.</param>
    /// <returns>The key, or else what is wrong with the file.</returns>
    public static async Task<(KeyFile? Key, KeyResult? Problem)> LoadAsync(string path, bool allowsOlder, Func<bool, CancellationToken, Task<Secret>> askPassphrase, TimeSpan limit, CancellationToken cancellationToken)
    {
        if (ProblemOf(path) is { } problem)
        {
            return (null, problem);
        }

        // Overwritten at the end, and never moved in memory, because most keys have no passphrase.
        var content = GC.AllocateArray<byte>(LongestFile + 1, pinned: true);
        var reading = Task.Run(() => Read(path, content), CancellationToken.None);
        try
        {
            // The file can be one that never answers, such as a pipe or one on a network drive that has gone.
            var length = await reading.WaitAsync(limit, cancellationToken);
            if (length > LongestFile)
            {
                return (null, KeyResult.FileDamaged);
            }

            var (file, state) = await ParseAsync(new ArraySegment<byte>(content, 0, length), passphrase: null, cancellationToken);
            for (var again = false; state == ParseState.Locked; again = true)
            {
                string passphrase;
                using (var typed = await askPassphrase(again, cancellationToken))
                {
                    // SSH.NET takes nothing else, so this copy stays until .NET reuses its memory.
                    passphrase = Encoding.UTF8.GetString(typed.Bytes.Span);
                }

                (file, state) = await ParseAsync(new ArraySegment<byte>(content, 0, length), passphrase, cancellationToken);
            }

            return file is null
                ? (null, state == ParseState.NotSupported ? KeyResult.FileNotSupported : KeyResult.FileDamaged)
                : (new KeyFile(file, allowsOlder), null);
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException)
        {
            return (null, KeyResult.FileNotFound);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or TimeoutException)
        {
            return (null, KeyResult.FileNotReadable);
        }
        finally
        {
            _ = reading.ContinueWith(_ => CryptographicOperations.ZeroMemory(content), TaskScheduler.Default);
        }
    }

    public void Dispose()
    {
        _file.Dispose();
    }

    private static KeyResult? ProblemOf(string path)
    {
        // Also the longer ways to write one, such as \\?\UNC\ and \??\UNC\. Windows signs in to the other computer to open such a file, which tells it enough to guess the user's password.
        if (OperatingSystem.IsWindows() && path is ['\\' or '/', '\\' or '/' or '?', ..])
        {
            return KeyResult.FileNotLocal;
        }

        // For example one from another system, in a list of hosts that the user took along.
        return Path.IsPathFullyQualified(path) ? null : KeyResult.FileNotFound;
    }

    private static int Read(string path, byte[] content)
    {
        using var file = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete, bufferSize: 0);
        return file.ReadAtLeast(content, content.Length, throwOnEndOfStream: false);
    }

    private enum ParseState
    {
        Parsed,

        /// <summary>It needs a passphrase, or another one.</summary>
        Locked,
        Damaged,
        NotSupported,
    }

    /// <summary>On a thread of its own, because making a key from a passphrase takes long on purpose.</summary>
    private static Task<(PrivateKeyFile? File, ParseState State)> ParseAsync(ArraySegment<byte> content, string? passphrase, CancellationToken cancellationToken)
    {
        return Task.Run(() => Parse(content, passphrase), CancellationToken.None).WaitAsync(cancellationToken);
    }

    [SuppressMessage("Design", "CA1031", Justification = "SSH.NET passes on whatever a damaged file or a wrong passphrase causes.")]
    private static (PrivateKeyFile? File, ParseState State) Parse(ArraySegment<byte> content, string? passphrase)
    {
        // For this format SSH.NET does not say that the passphrase is missing.
        if (string.IsNullOrEmpty(passphrase) && content.AsSpan().IndexOf("-----BEGIN ENCRYPTED PRIVATE KEY-----"u8) >= 0)
        {
            return (null, ParseState.Locked);
        }

        try
        {
            using var stream = new MemoryStream(content.Array!, content.Offset, content.Count, writable: false); // It always has one.
            return (new PrivateKeyFile(stream, passphrase), ParseState.Parsed);
        }
        catch (SshPassPhraseNullOrEmptyException)
        {
            return (null, ParseState.Locked);
        }
        catch (Exception error)
        {
            // Only its words tell that SSH.NET does not know the type of the key or how it is encrypted.
            var isUnknown = error is NotSupportedException || (error is SshException && error.Message.Contains("supported", StringComparison.Ordinal));
            return (null, isUnknown ? ParseState.NotSupported : passphrase is null ? ParseState.Damaged : ParseState.Locked);
        }
    }
}
