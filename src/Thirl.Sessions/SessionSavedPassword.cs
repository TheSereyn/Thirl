namespace Thirl.Sessions;

/// <summary>When one session may offer the saved password of its host. It keeps no copy of it.</summary>
/// <param name="passwords">Has the password.</param>
/// <param name="tries">Whether another session is trying it now.</param>
/// <param name="id">Which one, or null when the user is always asked.</param>
/// <param name="host">The host of the session.</param>
internal sealed class SessionSavedPassword(ISavedPasswords passwords, SavedPasswordTries tries, string? id, HostPlace host)
{
    private readonly Lock _lock = new();

    /// <summary>What the host got. Null until then.</summary>
    private SavedPasswordVersion? _offered;

    /// <summary>Set when a host refused it, alone or together with something else, now or before.</summary>
    private SavedPasswordVersion? _refused;

    /// <summary>The attempt to connect that goes on now. Null when there is none, and then nothing is offered.</summary>
    private object? _attempt;

    /// <summary>Set while it is what the host judges next.</summary>
    private SavedPasswordTries.Turn? _turn;

    /// <summary>The host has it, and did not say yet what it thinks of it. It can outlast the turn.</summary>
    private bool _isUnjudged;

    /// <summary>Only once for each time that the session connects, because many tries can lock the user out.</summary>
    private bool _wasOffered;

    /// <summary>The host said no to <see cref="_refused"/> alone. Then only the user can say what is right.</summary>
    private bool _wasRefused;

    /// <summary>Completes when the refusal is saved.</summary>
    private Task _refusing = Task.CompletedTask;

    /// <summary>Whether the host refused it, so that this session does not offer it again.</summary>
    public bool IsRefused
    {
        get
        {
            lock (_lock)
            {
                return _wasRefused && ToUpdate is not null;
            }
        }
    }

    /// <summary>The one that the user can put right by typing another one. Null when it was not refused.</summary>
    public SavedPasswordVersion? Refused
    {
        get
        {
            lock (_lock)
            {
                return _refused;
            }
        }
    }

    /// <summary>Likewise, but null as well when the user has put it right in another session.</summary>
    public SavedPasswordVersion? ToUpdate => Refused is { } refused && passwords.IsCurrent(refused) ? refused : null;

    /// <summary>The user saved what the host accepted. From now on, that is the saved password of the session.</summary>
    /// <param name="newId">Which one. It can be the same with another content.</param>
    public void Adopt(string newId)
    {
        lock (_lock)
        {
            id = newId;
            _refused = null;
            _wasRefused = false;
        }
    }

    /// <summary>A new attempt to connect begins.</summary>
    public void Start()
    {
        lock (_lock)
        {
            GiveOther();
            _attempt = new object();
        }
    }

    /// <summary>What the host judges next is something else. It took the saved password, if it has that.</summary>
    public void GiveOther()
    {
        lock (_lock)
        {
            End(isAccepted: null);
            _isUnjudged = false;
        }
    }

    /// <summary>
    /// The host asks for more before it judges, for a code as an example. The other sessions do not wait for that, because
    /// it can take the user long.
    /// </summary>
    public void GiveMore()
    {
        End(isAccepted: null);
    }

    /// <summary>The session had a shell and dropped, so the password may be offered again, unless it was refused.</summary>
    public void AllowOffer()
    {
        lock (_lock)
        {
            _wasOffered = false;
        }
    }

    /// <summary>
    /// The host refused what it got last. When that was the saved password with something else, either can be wrong. The
    /// password then counts as refused for all hosts, because the user can lose more by a locked account than by a question.
    /// </summary>
    public void Refuse()
    {
        lock (_lock)
        {
            if (!_isUnjudged || _offered is null)
            {
                return;
            }

            // Also when the attempt is over, because the user can close a session before the host answers.
            _isUnjudged = false;
            _wasRefused = _turn is not null;
            _refused = _offered;

            // Before the next session gets its turn.
            _refusing = passwords.RefuseAsync(_offered);
            End(isAccepted: false);
        }
    }

    /// <summary>The host let the user in.</summary>
    public void Accept()
    {
        lock (_lock)
        {
            End(isAccepted: true);
            _isUnjudged = false;
        }
    }

    /// <summary>The attempt to connect is over, whatever came of it. Completes when a refusal is saved, also when the session is closed.</summary>
    public Task FinishAsync()
    {
        lock (_lock)
        {
            End(isAccepted: null);
            _attempt = null;
            return _refusing;
        }
    }

    /// <summary>The password to offer to the host now, or what is in the way. Nothing at all when there is nothing to offer or to say.</summary>
    /// <exception cref="OperationCanceledException">The attempt to connect is over.</exception>
    public async Task<SavedPasswordAnswer> TakeAsync(CancellationToken cancellationToken)
    {
        object? attempt;
        string wanted;
        lock (_lock)
        {
            attempt = _attempt;
            var isRefused = IsRefused;
            if (id is null || _wasOffered || isRefused)
            {
                return new SavedPasswordAnswer(null, isRefused ? SavedPasswordProblem.Refused : null);
            }

            wanted = id;
        }

        var turn = await tries.BeginAsync(wanted, passwords.IsCurrent, cancellationToken);
        SavedPasswordAnswer? answer = null;
        var isGiven = false;
        try
        {
            answer = await passwords.TakeAsync(wanted, host, cancellationToken);
            lock (_lock)
            {
                // Not once the attempt is over, because then nobody would end the turn.
                cancellationToken.ThrowIfCancellationRequested();
                if (attempt is null || attempt != _attempt)
                {
                    throw new OperationCanceledException("The attempt to connect is over.");
                }

                if (answer.Password is not null)
                {
                    _turn = turn;
                    _offered = answer.Version;
                    _wasOffered = _isUnjudged = isGiven = true;
                }
            }

            return answer;
        }
        catch
        {
            answer?.Password?.Dispose();
            throw;
        }
        finally
        {
            if (!isGiven)
            {
                turn.End(isAccepted: null);
            }
        }
    }

    /// <summary>The user wants it sent to this host.</summary>
    /// <returns>What is wrong, or null when it is allowed.</returns>
    public Task<SavedPasswordProblem?> AllowAsync(SavedPasswordQuestion question, CancellationToken cancellationToken)
    {
        return id is null ? Task.FromResult<SavedPasswordProblem?>(null) : passwords.AllowAsync(id, host, question.WasRefused, cancellationToken);
    }

    /// <summary>The user would rather type. When a host refused the saved one before, what they type can put it right.</summary>
    public void Decline(SavedPasswordAnswer asked)
    {
        lock (_lock)
        {
            if (asked.Question is { WasRefused: true, IsOtherHost: false })
            {
                _refused = asked.Version;
            }
        }
    }

    public Task WaitUntilOpenAsync(CancellationToken cancellationToken)
    {
        return passwords.WaitUntilOpenAsync(cancellationToken);
    }

    private void End(bool? isAccepted)
    {
        lock (_lock)
        {
            _turn?.End(isAccepted, _offered);
            _turn = null;
        }
    }
}
