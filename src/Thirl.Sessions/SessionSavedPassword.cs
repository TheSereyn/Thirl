namespace Thirl.Sessions;

/// <summary>When one session may offer the saved password of its host. It keeps no copy of it.</summary>
/// <param name="passwords">Has the password.</param>
/// <param name="id">Which one, or null when the user is always asked.</param>
/// <param name="host">The host of the session.</param>
internal sealed class SessionSavedPassword(ISavedPasswords passwords, string? id, HostPlace host)
{
    private readonly Lock _lock = new();

    /// <summary>It is what the host judges next.</summary>
    private bool _wasGiven;

    /// <summary>Only once for each time that the session connects, because many tries can lock the user out.</summary>
    private bool _wasOffered;

    /// <summary>The host said no. Then only the user can say what is right.</summary>
    private bool _wasRefused;

    /// <summary>Whether the host refused it, so that this session does not offer it again.</summary>
    public bool IsRefused
    {
        get
        {
            lock (_lock)
            {
                return _wasRefused;
            }
        }
    }

    /// <summary>What the host judges next is something else, as on a new connection or once it asks for more.</summary>
    public void GiveOther()
    {
        lock (_lock)
        {
            _wasGiven = false;
        }
    }

    /// <summary>The session had a shell and dropped, so the password may be offered again, unless it was refused.</summary>
    public void AllowOffer()
    {
        lock (_lock)
        {
            _wasOffered = false;
        }
    }

    /// <summary>The host refused what it got last.</summary>
    public void Refuse()
    {
        lock (_lock)
        {
            _wasRefused |= _wasGiven;
            _wasGiven = false;
        }
    }

    /// <summary>The password to offer to the host now, or what is wrong with it. Neither when there is nothing to offer or to say.</summary>
    public async Task<SavedPasswordAnswer> TakeAsync(CancellationToken cancellationToken)
    {
        lock (_lock)
        {
            if (id is null || _wasOffered || _wasRefused)
            {
                return new SavedPasswordAnswer(null, _wasRefused ? SavedPasswordProblem.Refused : null);
            }
        }

        var answer = await passwords.TakeAsync(id, host, cancellationToken);
        if (answer.Password is not null)
        {
            lock (_lock)
            {
                _wasOffered = _wasGiven = true;
            }
        }

        return answer;
    }

    public Task WaitUntilOpenAsync(CancellationToken cancellationToken)
    {
        return passwords.WaitUntilOpenAsync(cancellationToken);
    }
}
