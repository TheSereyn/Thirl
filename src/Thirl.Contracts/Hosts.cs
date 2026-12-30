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
/// <param name="IsUnreadable">There is a file, but it is damaged or cannot be opened. So the list is empty.</param>
public sealed record ReadHostsResponse(IReadOnlyList<SavedHostInfo> Hosts, bool IsUnreadable);

/// <summary>Saves a host. The answer is the list with it. For the values see <see cref="SavedHostInfo"/>.</summary>
public sealed record AddHostRequest(string Name, SessionKind Kind, string Address, string Notes, LineSettingsInfo? Line = null);
