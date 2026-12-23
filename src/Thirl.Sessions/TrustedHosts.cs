namespace Thirl.Sessions;

/// <summary>Where the trusted hosts are kept between two starts of Thirl.</summary>
public interface ITrustedHostsFile
{
    /// <summary>The text of the file. Empty when there is none yet.</summary>
    /// <exception cref="IOException">The file cannot be read.</exception>
    Task<string> ReadAsync(CancellationToken cancellationToken);

    /// <summary>Replaces the file as a whole, so that a crash leaves the old one or the new one.</summary>
    /// <exception cref="IOException">The file cannot be written.</exception>
    Task WriteAsync(string text, CancellationToken cancellationToken);
}

/// <summary>Remembers the keys of the hosts that the user trusts.</summary>
public sealed class TrustedHosts(ITrustedHostsFile file) : IDisposable
{
    private readonly SemaphoreSlim _using = new(1);

    /// <summary>The keys that are trusted for a host. Empty when it is not known.</summary>
    /// <exception cref="TrustedHostsException">The file is damaged or cannot be read, so nobody knows whether the host is trusted.</exception>
    public Task<IReadOnlyList<HostKey>> KeysOfAsync(HostAddress address, CancellationToken cancellationToken)
    {
        return UseAsync(async () => (await ReadAsync(cancellationToken)).KeysOf(address), cancellationToken);
    }

    /// <summary>Trusts one key for a host from now on, instead of any it had.</summary>
    /// <exception cref="TrustedHostsException">The file cannot be read or written.</exception>
    public Task TrustAsync(HostAddress address, HostKey key, CancellationToken cancellationToken)
    {
        return UseAsync(
            async () =>
            {
                // Read again, because it can have changed since.
                var hosts = await ReadAsync(cancellationToken);
                await file.WriteAsync(hosts.WithKey(address, key).ToString(), cancellationToken);
                return true;
            },
            cancellationToken);
    }

    public void Dispose()
    {
        _using.Dispose();
    }

    private async Task<KnownHosts> ReadAsync(CancellationToken cancellationToken)
    {
        return KnownHosts.Parse(await file.ReadAsync(cancellationToken));
    }

    private async Task<T> UseAsync<T>(Func<Task<T>> use, CancellationToken cancellationToken)
    {
        await _using.WaitAsync(cancellationToken);
        try
        {
            return await use();
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or FormatException)
        {
            throw new TrustedHostsException("The trusted hosts cannot be used.", error);
        }
        finally
        {
            _using.Release();
        }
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
