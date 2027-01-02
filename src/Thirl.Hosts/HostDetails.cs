using Thirl.Sessions;

namespace Thirl.Hosts;

/// <summary>What the user says about a host to save it. It has no place for a password, only for the id of a saved one.</summary>
public sealed record HostDetails
{
    public const int LongestName = 100;
    public const int LongestNotes = 10_000;

    private const int LongestPasswordId = 100;

    private HostDetails(string name, HostKind kind, string address, LineSettings? line, string notes, string? folderId, string? passwordId, bool allowsOlderAlgorithms)
    {
        Name = name;
        Kind = kind;
        Address = address;
        Line = line;
        Notes = notes;
        FolderId = folderId;
        PasswordId = passwordId;
        AllowsOlderAlgorithms = allowsOlderAlgorithms;
    }

    /// <summary>Can be empty, and need not be unique.</summary>
    public string Name { get; }

    public HostKind Kind { get; }

    /// <summary>As the user typed it. For a serial port, its name. An SSH address can lack the username, which Thirl then asks for.</summary>
    public string Address { get; }

    /// <summary>How to use a serial port, and only for that.</summary>
    public LineSettings? Line { get; }

    /// <summary>Can be empty.</summary>
    public string Notes { get; }

    /// <summary>The folder that it is in, or null at the top. Only a <see cref="HostList"/> knows whether that is there.</summary>
    public string? FolderId { get; }

    /// <summary>The saved password of an SSH host, or null when the user is asked. Only the vault knows whether that is there.</summary>
    public string? PasswordId { get; }

    /// <summary>The user allowed algorithms for this SSH host that are less safe, for when it has no better ones.</summary>
    public bool AllowsOlderAlgorithms { get; }

    /// <summary>The host and port of an SSH host. Null for the other kinds.</summary>
    public HostPlace? Place => Kind == HostKind.Ssh ? HostPlace.Of(Address) : null;

    /// <returns>What is wrong with the address, or null when nothing is.</returns>
    /// <exception cref="ArgumentException">Something else is wrong.</exception>
    public static AddressProblem? Create(string name, HostKind kind, string address, LineSettings? line, string notes, string? folderId, string? passwordId, bool allowsOlderAlgorithms, out HostDetails? details)
    {
        ArgumentNullException.ThrowIfNull(name);
        ArgumentNullException.ThrowIfNull(address);
        ArgumentNullException.ThrowIfNull(notes);
        name = name.Trim();
        if (name.Length > LongestName || name.Any(char.IsControl))
        {
            throw new ArgumentException("The name is not valid.", nameof(name));
        }

        if (notes.Length > LongestNotes)
        {
            throw new ArgumentException("The notes are too long.", nameof(notes));
        }

        if ((kind == HostKind.Serial) != (line is not null))
        {
            throw new ArgumentException("A serial port needs line settings, and nothing else has them.", nameof(line));
        }

        if (passwordId is not null && (kind != HostKind.Ssh || !IsPasswordId(passwordId)))
        {
            throw new ArgumentException("The id of the password is not valid.", nameof(passwordId));
        }

        if (allowsOlderAlgorithms && kind != HostKind.Ssh)
        {
            throw new ArgumentException("Only an SSH host can have older algorithms.", nameof(allowsOlderAlgorithms));
        }

        var problem = kind switch
        {
            HostKind.Ssh => ParseSsh(address),
            HostKind.Telnet => TelnetAddress.Parse(address, out _),
            HostKind.Serial => SerialAddress.Parse(address, line!, out _), // Checked above.
            _ => throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown kind."),
        };
        if (problem is AddressProblem.MissingUsername)
        {
            problem = null;
        }

        details = problem is null ? new HostDetails(name, kind, address.Trim(), line, notes, folderId, passwordId, allowsOlderAlgorithms) : null;
        return problem;
    }

    /// <summary>Whether this can be the id of a saved password.</summary>
    public static bool IsPasswordId(string id)
    {
        return !string.IsNullOrWhiteSpace(id) && id.Length <= LongestPasswordId;
    }

    /// <summary>The same with another saved password, or with none.</summary>
    public HostDetails WithPassword(string? id)
    {
        return new HostDetails(Name, Kind, Address, Line, Notes, FolderId, id, AllowsOlderAlgorithms);
    }

    /// <summary>What is left of an address with <see cref="AddressProblem.PasswordInAddress"/> when the colon and what follows it in the username go.</summary>
    public static string WithoutPassword(string address)
    {
        ArgumentNullException.ThrowIfNull(address);
        var at = address.LastIndexOf('@', StringComparison.Ordinal);
        if (at < 0)
        {
            return address;
        }

        var username = address[..at].Split(':')[0];
        return username.Length == 0 ? address[(at + 1)..] : username + address[at..];
    }

    private static AddressProblem? ParseSsh(string address)
    {
        var problem = HostAddress.Parse(address, out var parsed);
        return parsed?.Username.Contains(':', StringComparison.Ordinal) == true ? AddressProblem.PasswordInAddress : problem;
    }
}

public enum HostKind
{
    Ssh,
    Telnet,
    Serial,
}
