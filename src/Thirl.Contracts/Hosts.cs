using System.Text.Json.Serialization;

namespace Thirl.Contracts;

/// <summary>A host that the user saved. The file <c>hosts.json</c> has it in this form, so a change here must still read the old files.</summary>
/// <param name="Id">Tells it from the others.</param>
/// <param name="Name">Can be empty, and need not be unique.</param>
/// <param name="Kind">How to reach it.</param>
/// <param name="Address">As in <see cref="OpenSessionRequest"/>, but the username can be missing.</param>
/// <param name="Notes">Can be empty.</param>
/// <param name="Line">How to use a serial port, and only for that.</param>
/// <param name="FolderId">The folder that it is in, or null at the top.</param>
/// <param name="PasswordId">The saved password of an SSH host, by its id in the vault. Null when the user is asked each time.</param>
/// <param name="KeyFile">The path of the private key to sign in to an SSH host with, or null for another way. Never the key itself.</param>
/// <param name="Agent">How to sign in to an SSH host with the SSH agent, or null for another way. Left out then, as the next one is.</param>
/// <param name="AllowsOlderAlgorithms">The user allowed algorithms for this SSH host that are less safe, for when it has no better ones. Left out when false, because an earlier Thirl takes a file with a member that it does not know for damaged.</param>
public sealed record SavedHostInfo(string Id, string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null, string? FolderId = null, string? PasswordId = null, string? KeyFile = null, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] AgentChoiceInfo? Agent = null, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool AllowsOlderAlgorithms = false);

/// <summary>A folder with saved hosts. The file has it in this form as well.</summary>
/// <param name="Id">Tells it from the others.</param>
/// <param name="Name">Never empty. No other folder in the same place has it, also not in other capitals.</param>
/// <param name="ParentId">The folder that it is in, or null at the top.</param>
public sealed record FolderInfo(string Id, string Name, string? ParentId = null);

/// <summary>Every saved host and folder, in the order in which they were added.</summary>
/// <param name="Hosts">Every saved host.</param>
/// <param name="Folders">Every folder. A file from before there were any has none.</param>
public sealed record HostListInfo(IReadOnlyList<SavedHostInfo> Hosts, IReadOnlyList<FolderInfo>? Folders = null);

/// <param name="Hosts">Every saved host.</param>
/// <param name="Folders">Every folder.</param>
/// <param name="IsDamaged">There is a file, but some of it cannot be right. So the list is empty.</param>
/// <param name="PasswordsRemovedFrom">The ids of the hosts whose address could hold a password, which an earlier Thirl allowed. The list has it no more.</param>
/// <param name="ArePasswordsStillInFile">The file could not be saved without those passwords.</param>
public sealed record ReadHostsResponse(IReadOnlyList<SavedHostInfo> Hosts, IReadOnlyList<FolderInfo> Folders, bool IsDamaged, IReadOnlyList<string> PasswordsRemovedFrom, bool ArePasswordsStillInFile);

/// <summary>Saves a host. The answer is the list with it, as the last one. For the other values see <see cref="SavedHostInfo"/>.</summary>
/// <param name="PasswordId">A saved password that the user chose for it. The vault has to be open.</param>
/// <param name="NewPassword">A password to save for it in the vault, which has to be open.</param>
/// <param name="PasswordName">What to call the new one. Without it, it is called after the address.</param>
public sealed record AddHostRequest(string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null, string? FolderId = null, string? PasswordId = null, string? NewPassword = null, string? PasswordName = null, string? KeyFile = null, AgentChoiceInfo? Agent = null, bool AllowsOlderAlgorithms = false)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return nameof(AddHostRequest);
    }
}

/// <summary>Replaces every detail of a saved host. The answer is the new list. Sessions with it go on as they are.</summary>
/// <param name="PasswordId">The saved password that it has already, to keep it, or another one that the user chose. For another one, the vault has to be open. With neither this nor a new one, the user is asked each time.</param>
/// <param name="NewPassword">A password to save for it in the vault, which has to be open.</param>
/// <param name="PasswordName">What to call the new one. Without it, it is called after the address.</param>
public sealed record ChangeHostRequest(string Id, string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null, string? FolderId = null, string? PasswordId = null, string? NewPassword = null, string? PasswordName = null, string? KeyFile = null, AgentChoiceInfo? Agent = null, bool AllowsOlderAlgorithms = false)
{
    /// <summary>Leaves the password out, so that no log can hold it.</summary>
    public override string ToString()
    {
        return $"{nameof(ChangeHostRequest)} {{ {nameof(Id)} = {Id} }}";
    }
}

/// <summary>Deletes a saved host. The answer is the list without it. Sessions with it go on.</summary>
public sealed record DeleteHostRequest(string Id);

/// <summary>Makes a folder. The answer is the list with it.</summary>
public sealed record AddFolderRequest(string Name, string? ParentId = null);

/// <summary>Gives a folder another name. The answer is the new list.</summary>
public sealed record RenameFolderRequest(string Id, string Name);

/// <summary>Moves a folder, with all that is in it, into another one. The answer is the new list.</summary>
/// <param name="Id">Which folder.</param>
/// <param name="ParentId">The folder to put it in, or null for the top.</param>
public sealed record MoveFolderRequest(string Id, string? ParentId = null);

/// <summary>Deletes a folder with every host and folder in it. The answer is what is left.</summary>
/// <param name="Id">Which folder.</param>
/// <param name="Hosts">How many hosts the user was told that it holds, also further inside.</param>
/// <param name="Folders">How many folders the user was told that it holds, also further inside.</param>
public sealed record DeleteFolderRequest(string Id, int Hosts, int Folders);
