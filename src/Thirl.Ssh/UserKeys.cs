using Renci.SshNet.Security;

namespace Thirl.Ssh;

/// <summary>What one sign-in with a key can use, wherever the private keys are.</summary>
internal abstract class UserKeys : IDisposable
{
    /// <summary>The ways to sign with the keys, in the order in which the host is asked about them.</summary>
    public abstract IReadOnlyCollection<HostAlgorithm> HostKeyAlgorithms { get; }

    /// <summary>The last signature was made with SHA-1, which only happens when the host took nothing better.</summary>
    public abstract bool HasUsedSha1 { get; }

    /// <summary>The public half of the key that was asked to sign last, or null before that.</summary>
    public virtual byte[]? LastUsed => null;

    /// <summary>Something other than the host has to act now, such as a user whom the agent asks.</summary>
    public virtual bool IsSigning => false;

    public void Dispose()
    {
        Dispose(disposing: true);
        GC.SuppressFinalize(this);
    }

    protected virtual void Dispose(bool disposing)
    {
    }
}
