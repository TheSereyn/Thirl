namespace Thirl.Sessions;

/// <summary>Where the trusted hosts are kept between two starts of Thirl.</summary>
public interface ITrustedHostsFile
{
    /// <summary>The text of the file. Empty when there is none yet.</summary>
    /// <exception cref="IOException">The file cannot be read.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file.</exception>
    /// <exception cref="FormatException">The file is not text.</exception>
    Task<string> ReadAsync(CancellationToken cancellationToken);

    /// <summary>
    /// Changes the text of the file, or leaves it when <paramref name="change"/> returns null. Nobody else
    /// changes the file in between, also not another running copy of Thirl. A crash leaves the old text
    /// or the new one.
    /// </summary>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">The file is not text.</exception>
    Task ChangeAsync(Func<string, string?> change, CancellationToken cancellationToken);
}

/// <summary>Remembers the keys of the hosts that the user trusts.</summary>
public sealed class TrustedHosts(ITrustedHostsFile file)
{
    /// <summary>The keys that are trusted for a host. Empty when it is not trusted.</summary>
    /// <exception cref="TrustedHostsException">The file is damaged or cannot be read, so nobody knows whether the host is trusted.</exception>
    public async Task<IReadOnlyList<HostKey>> KeysOfAsync(HostAddress address, CancellationToken cancellationToken)
    {
        try
        {
            return KnownHosts.Parse(await file.ReadAsync(cancellationToken)).KeysOf(address);
        }
        catch (Exception error) when (IsUnavailable(error))
        {
            throw new TrustedHostsException("The trusted hosts cannot be read.", error);
        }
    }

    /// <summary>
    /// Trusts one key for a host from now on, instead of the keys that the user was shown. Does nothing when
    /// other keys are trusted by now, because the user has not seen those.
    /// </summary>
    /// <exception cref="TrustedHostsException">The file cannot be read or written.</exception>
    public async Task TrustAsync(HostAddress address, HostKey key, IReadOnlyList<HostKey> shown, CancellationToken cancellationToken)
    {
        try
        {
            await file.ChangeAsync(
                text =>
                {
                    var hosts = KnownHosts.Parse(text);
                    return hosts.KeysOf(address).SequenceEqual(shown) ? hosts.WithKey(address, key).ToString() : null;
                },
                cancellationToken);
        }
        catch (Exception error) when (IsUnavailable(error))
        {
            throw new TrustedHostsException("The trusted hosts cannot be changed.", error);
        }
    }

    private static bool IsUnavailable(Exception error)
    {
        return error is IOException or UnauthorizedAccessException or FormatException;
    }
}

/// <summary>The file with the trusted hosts is damaged, or cannot be read or written.</summary>
public sealed class TrustedHostsException : Exception
{
    public TrustedHostsException()
    {
    }

    public TrustedHostsException(string message)
        : base(message)
    {
    }

    public TrustedHostsException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
