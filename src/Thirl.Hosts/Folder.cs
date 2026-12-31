namespace Thirl.Hosts;

/// <summary>A place in the list for hosts and other folders.</summary>
/// <param name="Id">Tells it from the others.</param>
/// <param name="Name">No other folder in the same place has it, also not in other capitals.</param>
/// <param name="ParentId">The folder that it is in, or null at the top.</param>
public sealed record Folder(string Id, string Name, string? ParentId);

/// <summary>Why the user cannot do this with a folder.</summary>
public enum FolderProblem
{
    /// <summary>Another folder in the same place has this name.</summary>
    NameTaken,

    /// <summary>It would be deeper than <see cref="HostList.MostLevels"/>.</summary>
    TooDeep,

    /// <summary>It would be inside itself, or inside a folder that is in it.</summary>
    InsideItself,

    /// <summary>It holds more or less than the user agreed to delete.</summary>
    HoldsSomethingElse,
}
