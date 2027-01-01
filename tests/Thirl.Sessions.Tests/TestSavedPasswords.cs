namespace Thirl.Sessions.Tests;

/// <summary>Saved passwords in memory. The user can unlock them, and each one has the hosts that it may go to.</summary>
internal sealed class TestSavedPasswords : ISavedPasswords
{
    private readonly Dictionary<string, Saved> _passwords = [];
    private TaskCompletionSource _opened = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>How often a session got a password.</summary>
    public int Taken { get; private set; }

    /// <summary>Why the user's permission cannot be saved.</summary>
    public SavedPasswordProblem? AllowProblem { get; set; }

    public void Add(string id, string password, HostPlace host)
    {
        _passwords[id] = new Saved(password, [host]);
    }

    /// <summary>The user puts another one in its place.</summary>
    public void Replace(string id, string password)
    {
        var old = _passwords[id];
        _passwords[id] = new Saved(password, old.Hosts) { Number = old.Number + 1 };
    }

    public void Unlock()
    {
        _opened.TrySetResult();
    }

    public void Lock()
    {
        _opened = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    public bool IsRefused(string id)
    {
        return _passwords[id].IsRefused;
    }

    public Task<SavedPasswordAnswer> TakeAsync(string id, HostPlace host, CancellationToken cancellationToken)
    {
        return Task.FromResult(Take(id, host));
    }

    public Task<SavedPasswordProblem?> AllowAsync(string id, HostPlace host, bool knowsOfRefusal, CancellationToken cancellationToken)
    {
        if (AllowProblem is null)
        {
            _passwords[id].Hosts.Add(host);
            _passwords[id].IsRefused &= !knowsOfRefusal;
        }

        return Task.FromResult(AllowProblem);
    }

    public bool IsCurrent(SavedPasswordVersion version)
    {
        return _passwords[version.Id].Number == version.Number;
    }

    public Task RefuseAsync(SavedPasswordVersion refused)
    {
        _passwords[refused.Id].IsRefused |= IsCurrent(refused);
        return Task.CompletedTask;
    }

    public Task WaitUntilOpenAsync(CancellationToken cancellationToken)
    {
        return _opened.Task.WaitAsync(cancellationToken);
    }

    private SavedPasswordAnswer Take(string id, HostPlace host)
    {
        if (!_opened.Task.IsCompleted)
        {
            return new SavedPasswordAnswer(null, SavedPasswordProblem.Closed);
        }

        if (!_passwords.TryGetValue(id, out var saved))
        {
            return new SavedPasswordAnswer(null, SavedPasswordProblem.Missing);
        }

        var version = new SavedPasswordVersion(id, id, saved.Number);
        var isOther = !saved.Hosts.Contains(host);
        if (isOther || saved.IsRefused)
        {
            return new SavedPasswordAnswer(null, Question: new SavedPasswordQuestion(id, host, isOther, saved.IsRefused), Version: version);
        }

        Taken++;
        return new SavedPasswordAnswer(Secret.Of(saved.Password), Version: version);
    }

    private sealed record Saved(string Password, HashSet<HostPlace> Hosts)
    {
        public bool IsRefused { get; set; }

        public int Number { get; init; }
    }
}
