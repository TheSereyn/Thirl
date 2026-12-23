namespace Thirl.Sessions;

/// <summary>Whether and how sessions keep the password that signed them in.</summary>
/// <param name="guard">Protects the keys that the passwords are encrypted with.</param>
/// <param name="isWantedAsync">Whether the stored settings say that passwords are kept.</param>
public sealed class PasswordKeeping(IKeyGuard guard, Func<CancellationToken, Task<bool>> isWantedAsync)
{
    private volatile bool _isOff;

    /// <summary>The user switched it off since Thirl started. Counts at once, also when the settings cannot be saved.</summary>
    internal bool IsOff
    {
        get => _isOff;
        set => _isOff = value;
    }

    internal IKeyGuard Guard { get; } = guard;

    internal async Task<bool> IsAllowedAsync(CancellationToken cancellationToken)
    {
        return !IsOff && await isWantedAsync(cancellationToken) && !IsOff;
    }
}
