namespace Thirl.Sessions.Tests;

/// <summary>Saved passwords in memory. The user can unlock them, and each one belongs to one host.</summary>
internal sealed class TestSavedPasswords : ISavedPasswords
{
    private readonly Dictionary<string, (string Password, HostPlace Host)> _passwords = [];
    private TaskCompletionSource _opened = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>How often a session got a password.</summary>
    public int Taken { get; private set; }

    public void Add(string id, string password, HostPlace host)
    {
        _passwords[id] = (password, host);
    }

    public void Unlock()
    {
        _opened.TrySetResult();
    }

    public void Lock()
    {
        _opened = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    public Task<SavedPasswordAnswer> TakeAsync(string id, HostPlace host, CancellationToken cancellationToken)
    {
        SavedPasswordProblem? problem = !_opened.Task.IsCompleted ? SavedPasswordProblem.Closed
            : !_passwords.TryGetValue(id, out var saved) ? SavedPasswordProblem.Missing
            : saved.Host != host ? SavedPasswordProblem.OtherHost
            : null;
        Taken += problem is null ? 1 : 0;
        return Task.FromResult(new SavedPasswordAnswer(problem is null ? Secret.Of(_passwords[id].Password) : null, problem));
    }

    public Task WaitUntilOpenAsync(CancellationToken cancellationToken)
    {
        return _opened.Task.WaitAsync(cancellationToken);
    }
}
