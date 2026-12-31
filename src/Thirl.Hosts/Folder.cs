namespace Thirl.Hosts;

/// <summary>A place in the list for hosts and other folders.</summary>
/// <param name="Id">Tells it from the others.</param>
/// <param name="Name">No other folder in the same place has it, also not in other capitals.</param>
/// <param name="ParentId">The folder that it is in, or null at the top.</param>
public sealed record Folder(string Id, string Name, string? ParentId);

/// <summary>Why a folder cannot be where the user wants it, or have that name.</summary>
public enum FolderProblem
{
    /// <summary>Another folder in the same place has this name.</summary>
    NameTaken,

    /// <summary>It would be deeper than <see cref="HostList.MostLevels"/>.</summary>
    TooDeep,
}
