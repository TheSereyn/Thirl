namespace Thirl.Hosts;

/// <summary>A host that the user saved.</summary>
/// <param name="Id">Tells it from the others, which can have the same details.</param>
/// <param name="Details">What the user said about it.</param>
public sealed record SavedHost(string Id, HostDetails Details);

/// <summary>All the hosts that the user saved. A change makes a new list.</summary>
public sealed class HostList
{
    /// <exception cref="ArgumentException">An id is empty, or two hosts have the same one.</exception>
    public HostList(IEnumerable<SavedHost> hosts)
    {
        Hosts = [.. hosts];
        if (Hosts.Any(host => string.IsNullOrWhiteSpace(host.Id)) || Hosts.DistinctBy(host => host.Id).Count() != Hosts.Count)
        {
            throw new ArgumentException("Each host needs an id of its own.", nameof(hosts));
        }
    }

    public static HostList Empty { get; } = new([]);

    public IReadOnlyList<SavedHost> Hosts { get; }

    public HostList Add(HostDetails details)
    {
        return new HostList([.. Hosts, new SavedHost(Guid.NewGuid().ToString("N"), details)]);
    }
}
