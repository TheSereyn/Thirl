namespace Thirl.Contracts;

/// <summary>A host that the user saved. The file <c>hosts.json</c> has it in this form, so a change here must still read the old files.</summary>
/// <param name="Id">Tells it from the others.</param>
/// <param name="Name">Can be empty, and need not be unique.</param>
/// <param name="Kind">How to reach it.</param>
/// <param name="Address">As in <see cref="OpenSessionRequest"/>, but the username can be missing.</param>
/// <param name="Notes">Can be empty.</param>
/// <param name="Line">How to use a serial port, and only for that.</param>
public sealed record SavedHostInfo(string Id, string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null);

/// <summary>Every saved host, in the order in which they were added.</summary>
public sealed record HostListInfo(IReadOnlyList<SavedHostInfo> Hosts);

/// <param name="Hosts">Every saved host.</param>
/// <param name="IsDamaged">There is a file, but some of it cannot be right. So the list is empty.</param>
public sealed record ReadHostsResponse(IReadOnlyList<SavedHostInfo> Hosts, bool IsDamaged);

/// <summary>Saves a host. The answer is the list with it. For the values see <see cref="SavedHostInfo"/>.</summary>
public sealed record AddHostRequest(string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null);

/// <summary>Replaces every detail of a saved host. The answer is the new list. Sessions with it go on as they are.</summary>
public sealed record ChangeHostRequest(string Id, string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null);

/// <summary>Deletes a saved host. The answer is the list without it. Sessions with it go on.</summary>
public sealed record DeleteHostRequest(string Id);
