namespace Thirl.Sessions;

/// <summary>The password that signs one session in again after a drop, as long as it may be kept.</summary>
internal sealed class SessionPassword(PasswordKeeping keeping) : IDisposable
{
    private readonly Lock _lock = new();
    private KeptPassword? _kept;
    private bool _wasOffered;
    private bool _isDisposed;

    /// <summary>The user typed it. It replaces the last one, and is forgotten when the host refuses it.</summary>
    public async Task KeepAsync(Secret password, CancellationToken cancellationToken)
    {
        if (!await keeping.IsAllowedAsync(cancellationToken))
        {
            return;
        }

        lock (_lock)
        {
            _kept?.Dispose();
            // The session can have ended, and the user can have switched it off, since that was asked.
            _kept = _isDisposed || keeping.IsOff ? null : KeptPassword.TryCreate(keeping.Guard, password);
        }
    }

    /// <summary>The connection dropped, so the password may be offered to the host again.</summary>
    public void AllowOffer()
    {
        lock (_lock)
        {
            _wasOffered = false;
        }
    }

    /// <summary>
    /// The password to offer to the host. Null when there is none. Only once after each drop, because many
    /// tries with a password that is no longer right can lock the user out.
    /// </summary>
    public async Task<Secret?> TakeAsync(CancellationToken cancellationToken)
    {
        var isAllowed = await keeping.IsAllowedAsync(cancellationToken);
        lock (_lock)
        {
            var password = isAllowed && !keeping.IsOff && !_wasOffered ? _kept?.TryRead() : null;
            _wasOffered = true;
            if (password is null)
            {
                Forget();
            }

            return password;
        }
    }

    /// <summary>The attempt failed. A password that it offered is of no more use, because it is offered only once.</summary>
    public void ForgetIfOffered()
    {
        lock (_lock)
        {
            if (_wasOffered)
            {
                Forget();
            }
        }
    }

    public void Forget()
    {
        lock (_lock)
        {
            _kept?.Dispose();
            _kept = null;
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
}
