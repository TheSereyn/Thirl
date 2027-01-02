namespace Thirl.Hosts;

/// <summary>A host that the user saved.</summary>
/// <param name="Id">Tells it from the others, which can have the same details.</param>
/// <param name="Details">What the user said about it.</param>
public sealed record SavedHost(string Id, HostDetails Details);

/// <summary>All the hosts that the user saved, and their folders. A change makes a new list.</summary>
public sealed class HostList
{
    public const int LongestFolderName = 100;

    /// <summary>How deep folders can be inside each other.</summary>
    public const int MostLevels = 10;

    private readonly Dictionary<string, Folder> _folders = [];

    /// <exception cref="ArgumentException">An id is empty or not unique, a folder has no proper name or is too deep, or something is in a folder that is not there.</exception>
    public HostList(IEnumerable<SavedHost> hosts, IEnumerable<Folder> folders)
    {
        Hosts = [.. hosts];
        Folders = [.. folders];
        foreach (var folder in Folders)
        {
            if (string.IsNullOrWhiteSpace(folder.Id) || !_folders.TryAdd(folder.Id, folder))
            {
                throw new ArgumentException("Each folder needs an id of its own.", nameof(folders));
            }

            if (string.IsNullOrWhiteSpace(folder.Name) || folder.Name.Length > LongestFolderName || folder.Name.Any(char.IsControl))
            {
                throw new ArgumentException("The name of a folder is not valid.", nameof(folders));
            }
        }

        if (Hosts.Any(host => string.IsNullOrWhiteSpace(host.Id)) || Hosts.DistinctBy(host => host.Id).Count() != Hosts.Count)
        {
            throw new ArgumentException("Each host needs an id of its own.", nameof(hosts));
        }

        if (Hosts.Select(host => host.Details.FolderId).Concat(Folders.Select(folder => folder.ParentId)).Any(id => id is not null && !_folders.ContainsKey(id)))
        {
            throw new ArgumentException("A folder is missing.", nameof(folders));
        }

        // A folder that is inside itself is too deep as well.
        if (Folders.Any(folder => PathOf(folder).Take(MostLevels + 1).Count() > MostLevels))
        {
            throw new ArgumentException("A folder is too deep.", nameof(folders));
        }

        if (Folders.Any(IsNameTaken))
        {
            throw new ArgumentException("Two folders in one place have the same name.", nameof(folders));
        }
    }

    public static HostList Empty { get; } = new([], []);

    public IReadOnlyList<SavedHost> Hosts { get; }

    public IReadOnlyList<Folder> Folders { get; }

    /// <exception cref="KeyNotFoundException">The folder for it is not there.</exception>
    public HostList Add(HostDetails details)
    {
        CheckFolder(details.FolderId);
        return new HostList([.. Hosts, new SavedHost(NewId(), details)], Folders);
    }

    /// <exception cref="KeyNotFoundException">There is no host with this id, or the folder for it is not there.</exception>
    public HostList Change(string id, HostDetails details)
    {
        CheckFolder(details.FolderId);
        var changed = Find(id) with { Details = details };
        return new HostList(Hosts.Select(host => host.Id == id ? changed : host), Folders);
    }

    /// <exception cref="KeyNotFoundException">There is no host with this id.</exception>
    public HostList Delete(string id)
    {
        var deleted = Find(id);
        return new HostList(Hosts.Where(host => host != deleted), Folders);
    }

    /// <summary>Takes a saved password from all the hosts that use it.</summary>
    public HostList WithoutPassword(string passwordId)
    {
        return new HostList(
            Hosts.Select(host => host.Details.Ssh.PasswordId == passwordId ? host with { Details = host.Details.WithPassword(null) } : host),
            Folders);
    }

    /// <exception cref="KeyNotFoundException">The folder around it is not there.</exception>
    /// <exception cref="ArgumentException">The name is not valid.</exception>
    public FolderProblem? AddFolder(string name, string? parentId, out HostList? list)
    {
        ArgumentNullException.ThrowIfNull(name);
        CheckFolder(parentId);
        var folder = new Folder(NewId(), name.Trim(), parentId);
        FolderProblem? problem = IsNameTaken(folder) ? FolderProblem.NameTaken
            : parentId is not null && PathOf(_folders[parentId]).Count() == MostLevels ? FolderProblem.TooDeep
            : null;
        list = problem is null ? new HostList(Hosts, [.. Folders, folder]) : null;
        return problem;
    }

    /// <exception cref="KeyNotFoundException">There is no folder with this id.</exception>
    /// <exception cref="ArgumentException">The name is not valid.</exception>
    public FolderProblem? RenameFolder(string id, string name, out HostList? list)
    {
        ArgumentNullException.ThrowIfNull(name);
        CheckFolder(id);
        var renamed = _folders[id] with { Name = name.Trim() };
        FolderProblem? problem = IsNameTaken(renamed) ? FolderProblem.NameTaken : null;
        list = problem is null ? new HostList(Hosts, Folders.Select(folder => folder.Id == id ? renamed : folder)) : null;
        return problem;
    }

    /// <summary>Puts a folder, with all that is in it, into another one, or at the top.</summary>
    /// <exception cref="KeyNotFoundException">There is no folder with this id, or the one to put it in is not there.</exception>
    public FolderProblem? MoveFolder(string id, string? parentId, out HostList? list)
    {
        CheckFolder(id);
        CheckFolder(parentId);
        var moved = _folders[id] with { ParentId = parentId };
        var levelsAround = parentId is null ? 0 : PathOf(_folders[parentId]).Count();
        // Its own, and those of the folders inside it.
        var levels = Folders.Where(folder => IsIn(folder, id)).Max(folder => PathOf(folder).Count()) - PathOf(_folders[id]).Count() + 1;
        FolderProblem? problem = parentId is not null && IsIn(_folders[parentId], id) ? FolderProblem.InsideItself
            : IsNameTaken(moved) ? FolderProblem.NameTaken
            : levelsAround + levels > MostLevels ? FolderProblem.TooDeep
            : null;
        list = problem is null ? new HostList(Hosts, Folders.Select(folder => folder.Id == id ? moved : folder)) : null;
        return problem;
    }

    /// <summary>Deletes a folder with every host and folder in it, when those are as many as the user agreed to.</summary>
    /// <exception cref="KeyNotFoundException">There is no folder with this id.</exception>
    public FolderProblem? DeleteFolder(string id, int hosts, int folders, out HostList? list)
    {
        CheckFolder(id);
        var deleted = Folders.Where(folder => IsIn(folder, id)).Select(folder => folder.Id).ToHashSet();
        List<SavedHost> left = [.. Hosts.Where(host => host.Details.FolderId is not { } folder || !deleted.Contains(folder))];
        FolderProblem? problem = Hosts.Count - left.Count == hosts && deleted.Count - 1 == folders ? null : FolderProblem.HoldsSomethingElse;
        list = problem is null ? new HostList(left, Folders.Where(folder => !deleted.Contains(folder.Id))) : null;
        return problem;
    }

    private static string NewId()
    {
        return Guid.NewGuid().ToString("N");
    }

    /// <summary>A folder and those around it, from the inside. Never ends when it is inside itself.</summary>
    private IEnumerable<Folder> PathOf(Folder folder)
    {
        for (var around = folder; around is not null; around = around.ParentId is { } parent ? _folders[parent] : null)
        {
            yield return around;
        }
    }

    /// <summary>Whether a folder is the one with this id, or somewhere inside it.</summary>
    private bool IsIn(Folder folder, string id)
    {
        return PathOf(folder).Any(around => around.Id == id);
    }

    private bool IsNameTaken(Folder wanted)
    {
        return Folders.Any(folder => folder.Id != wanted.Id && folder.ParentId == wanted.ParentId && folder.Name.Equals(wanted.Name, StringComparison.OrdinalIgnoreCase));
    }

    private void CheckFolder(string? id)
    {
        if (id is not null && !_folders.ContainsKey(id))
        {
            throw new KeyNotFoundException("There is no such folder.");
        }
    }

    private SavedHost Find(string id)
    {
        return Hosts.FirstOrDefault(host => host.Id == id) ?? throw new KeyNotFoundException("There is no such host.");
    }
}
