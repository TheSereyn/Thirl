namespace Thirl.Sessions;

/// <summary>
/// A password that the user typed and wants to save. It waits, encrypted, until the host has accepted it and until it
/// is saved or the user gives that up, or until the session ends.
/// </summary>
internal sealed class PasswordToSave(IKeyGuard guard) : IDisposable
{
    private readonly Lock _lock = new();

    /// <summary>Null when there is none, or when this computer cannot protect it.</summary>
    private KeptPassword? _kept;
    private Progress _progress;
    private bool _isDisposed;

    private enum Progress
    {
        /// <summary>There is none.</summary>
        None,

        /// <summary>The host judges it next.</summary>
        Sent,

        /// <summary>The host went on to another way to sign in, so a refusal is not about it.</summary>
        Taken,

        /// <summary>The user is in.</summary>
        Accepted,
    }

    /// <summary>The host accepted it, and nobody has decided about it yet.</summary>
    public bool IsReady
    {
        get
        {
            lock (_lock)
            {
                return _progress == Progress.Accepted;
            }
        }
    }

    /// <summary>The user typed one, which takes the place of the last.</summary>
    /// <param name="password">What goes to the host.</param>
    /// <param name="isWanted">Whether to save it.</param>
    public void Type(Secret password, bool isWanted)
    {
        lock (_lock)
        {
            Forget();
            // An empty one is nothing to save.
            if (isWanted && password.Bytes.Length > 0 && !_isDisposed)
            {
                _kept = KeptPassword.TryCreate(guard, password);
                _progress = Progress.Sent;
            }
        }
    }

    /// <summary>A new attempt to connect begins. What the last one did not get accepted is of no use.</summary>
    public void Start()
    {
        lock (_lock)
        {
            if (_progress != Progress.Accepted)
            {
                Forget();
            }
        }
    }

    /// <summary>The host went on to another way to sign in.</summary>
    public void Pass()
    {
        Advance(Progress.Sent, Progress.Taken);
    }

    /// <summary>The host refused what it got last.</summary>
    public void Refuse()
    {
        lock (_lock)
        {
            if (_progress == Progress.Sent)
            {
                Forget();
            }
        }
    }

    /// <summary>The host let the user in.</summary>
    public void Accept()
    {
        lock (_lock)
        {
            Advance(Progress.Sent, Progress.Accepted);
            Advance(Progress.Taken, Progress.Accepted);
        }
    }

    /// <returns>Null when this computer cannot protect it, or does not give it back.</returns>
    /// <exception cref="WrongStateException">There is none that the host accepted.</exception>
    public Secret? Read()
    {
        lock (_lock)
        {
            return IsReady ? _kept?.TryRead() : throw new WrongStateException("The session has no password to save.");
        }
    }

    /// <summary>It is saved, or the user does not want that any more.</summary>
    public void Forget()
    {
        lock (_lock)
        {
            _kept?.Dispose();
            _kept = null;
            _progress = Progress.None;
        }
    }

    public void Dispose()
    {
        lock (_lock)
        {
            _isDisposed = true;
            Forget();
        }
    }

    private void Advance(Progress from, Progress to)
    {
        lock (_lock)
        {
            _progress = _progress == from ? to : _progress;
        }
    }
}
