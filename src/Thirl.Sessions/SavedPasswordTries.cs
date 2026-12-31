using System.Collections.Concurrent;

namespace Thirl.Sessions;

/// <summary>
/// Lets one session at a time try a saved password, unless a host accepted it a moment ago. Many hosts can check the same account,
/// so a wrong password that they all get at once would lock the user out.
/// </summary>
internal sealed class SavedPasswordTries(TimeProvider time)
{
    /// <summary>How long the password counts as right. Long enough for many sessions that connect together.</summary>
    private static readonly TimeSpan _trust = TimeSpan.FromMinutes(1);

    private readonly ConcurrentDictionary<string, Tries> _tries = new();

    /// <summary>Waits until the session may try it. The caller has to end that.</summary>
    /// <param name="id">Which password.</param>
    /// <param name="isCurrent">Whether the password is still the one that a host accepted. Another one in its place can be wrong.</param>
    /// <param name="cancellationToken">Stops the wait.</param>
    public async Task<Turn> BeginAsync(string id, Func<SavedPasswordVersion, bool> isCurrent, CancellationToken cancellationToken)
    {
        var tries = _tries.GetOrAdd(id, _ => new Tries());
        if (!IsTrusted(tries, isCurrent))
        {
            await tries.Free.WaitAsync(cancellationToken);
            if (!IsTrusted(tries, isCurrent))
            {
                return new Turn(this, tries, isAlone: true);
            }

            tries.Free.Release();
        }

        return new Turn(this, tries, isAlone: false);
    }

    private bool IsTrusted(Tries tries, Func<SavedPasswordVersion, bool> isCurrent)
    {
        lock (tries)
        {
            return tries.Accepted is var (version, at) && time.GetElapsedTime(at) < _trust && isCurrent(version);
        }
    }

    /// <summary>One try of a password.</summary>
    /// <param name="owner">Has the clock.</param>
    /// <param name="tries">All tries of that password.</param>
    /// <param name="isAlone">Others wait for this one.</param>
    internal sealed class Turn(SavedPasswordTries owner, Tries tries, bool isAlone)
    {
        /// <param name="isAccepted">What the host said, or null when that is not known.</param>
        /// <param name="version">What it said that about.</param>
        public void End(bool? isAccepted, SavedPasswordVersion? version = null)
        {
            if (isAccepted is not null)
            {
                lock (tries)
                {
                    tries.Accepted = isAccepted.Value && version is not null ? (version, owner.Now) : null;
                }
            }

            if (isAlone)
            {
                tries.Free.Release();
            }
        }
    }

    internal sealed class Tries
    {
        public SemaphoreSlim Free { get; } = new(1);

        /// <summary>What a host accepted last, and when, unless one refused it after that.</summary>
        public (SavedPasswordVersion Version, long At)? Accepted { get; set; }
    }

    private long Now => time.GetTimestamp();
}
