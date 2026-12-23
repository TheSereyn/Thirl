namespace Thirl.Sessions;

/// <summary>How one session reaches its host, the first time and after a drop. Each kind of session has its own.</summary>
internal interface ILink : IDisposable
{
    Task<IShell> ConnectAsync(CancellationToken cancellationToken);

    Task<IShell> ReconnectAsync(CancellationToken cancellationToken);

    /// <summary>Whether a session that ended for this reason only dropped, so that it connects again by itself.</summary>
    bool IsDrop(EndReason reason);

    /// <summary>The session dropped, and attempts to reconnect follow.</summary>
    void StartReconnecting();

    /// <summary>An attempt to reconnect failed, and another one can follow.</summary>
    void AttemptFailed();
}
