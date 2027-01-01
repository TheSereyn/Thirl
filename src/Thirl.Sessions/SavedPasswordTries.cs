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
    public async Task<Turn> BeginAsync(string id, CancellationToken cancellationToken)
    {
        var tries = _tries.GetOrAdd(id, _ => new Tries());
        if (!IsTrusted(tries))
        {
            await tries.Free.WaitAsync(cancellationToken);
            if (!IsTrusted(tries))
            {
                return new Turn(this, tries, isAlone: true);
            }

            tries.Free.Release();
        }

        return new Turn(this, tries, isAlone: false);
    }

    private bool IsTrusted(Tries tries)
    {
        lock (tries)
        {
            return tries.Accepted is { } accepted && time.GetElapsedTime(accepted) < _trust;
        }
    }

    /// <summary>One try of a password.</summary>
    /// <param name="owner">Has the clock.</param>
    /// <param name="tries">All tries of that password.</param>
    /// <param name="isAlone">Others wait for this one.</param>
    internal sealed class Turn(SavedPasswordTries owner, Tries tries, bool isAlone)
    {
        /// <param name="isAccepted">What the host said, or null when that is not known.</param>
        public void End(bool? isAccepted)
        {
            if (isAccepted is not null)
            {
                lock (tries)
                {
                    tries.Accepted = isAccepted.Value ? owner.Now : null;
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

        /// <summary>When a host accepted it last, unless one refused it after that.</summary>
        public long? Accepted { get; set; }
    }

    private long Now => time.GetTimestamp();
}
