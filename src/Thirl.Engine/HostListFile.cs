using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Thirl.Contracts;
using Thirl.Hosts;
using Thirl.Sessions;

namespace Thirl.Engine;

/// <summary>
/// The file <c>hosts.json</c> in Thirl's data folder. When any part of it cannot be right, all of it counts as
/// damaged. So no host goes missing without a word. Only a password in an address, which an earlier Thirl allowed, is no
/// damage. It never stays in the file, because that is plain text.
/// </summary>
internal sealed partial class HostListFile(string dataFolder) : IAsyncDisposable
{
    private static readonly JsonSerializerOptions _format = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        AllowDuplicateProperties = false,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false) },
    };

    private readonly PrivateTextFile _file = new(dataFolder, "hosts.json", WithoutPasswords);

    /// <returns>The list, and the ids of the hosts whose address had a password until now.</returns>
    /// <exception cref="IOException">The file cannot be read, or a password in it cannot be taken out.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file, likewise.</exception>
    /// <exception cref="FormatException">The file is damaged.</exception>
    public async Task<(HostList List, IReadOnlyList<string> PasswordsRemovedFrom)> ReadAsync(CancellationToken cancellationToken)
    {
        var read = Parse(await _file.ReadAsync(cancellationToken));
        // Saving is enough, because what is parsed has none.
        return read.PasswordsRemovedFrom.Count == 0 ? read : (await ChangeAsync(list => list, cancellationToken), read.PasswordsRemovedFrom);
    }

    /// <summary>Changes the list, and returns the new one.</summary>
    /// <param name="change">Makes the new list.</param>
    /// <param name="cancellationToken">Stops the wait for the file.</param>
    /// <param name="startAgain">Whether a damaged file makes place for a new list. It is kept beside that.</param>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    /// <exception cref="FormatException">The file is damaged, and <paramref name="startAgain"/> is off.</exception>
    public async Task<HostList> ChangeAsync(Func<HostList, HostList> change, CancellationToken cancellationToken, bool startAgain = false)
    {
        var list = HostList.Empty;
        await _file.ChangeAsync(
            text =>
            {
                list = change(Parse(text).List);
                return JsonSerializer.Serialize(Messages.ToInfo(list), _format) + "\n";
            },
            cancellationToken,
            startAgain);
        return list;
    }

    /// <summary>Waits for the changes that are under way.</summary>
    public async ValueTask DisposeAsync()
    {
        await _file.WaitForChangesAsync();
    }

    private static (HostList List, IReadOnlyList<string> PasswordsRemovedFrom) Parse(string? text)
    {
        if (text is null)
        {
            return (HostList.Empty, []);
        }

        try
        {
            var list = JsonSerializer.Deserialize<HostListInfo>(text, _format) ?? throw new FormatException("There is no list.");
            List<string> passwordsRemovedFrom = [];
            var hosts = list.Hosts.Select(host => ToHost(host, passwordsRemovedFrom));
            return (new HostList(hosts, (list.Folders ?? []).Select(ToFolder)), passwordsRemovedFrom);
        }
        catch (Exception error) when (error is JsonException or ArgumentException)
        {
            throw new FormatException("The list of hosts is damaged.", error);
        }
    }

    private static Folder ToFolder(FolderInfo? folder)
    {
        return folder is null ? throw new FormatException("A folder is missing.") : new Folder(folder.Id, folder.Name, folder.ParentId);
    }

    /// <param name="host">JSON can hold null where the contract does not.</param>
    /// <param name="passwordsRemovedFrom">Gets the id when the address had a password.</param>
    private static SavedHost ToHost(SavedHostInfo? host, List<string> passwordsRemovedFrom)
    {
        if (host is null)
        {
            throw new FormatException("A host is missing.");
        }

        if (ToDetails(host, out var details) is AddressProblem.PasswordInAddress)
        {
            passwordsRemovedFrom.Add(host.Id);
            ToDetails(host with { Address = HostDetails.WithoutPassword(host.Address) }, out details);
        }

        return details is null ? throw new FormatException("A host is not valid.") : new SavedHost(host.Id, details);
    }

    private static AddressProblem? ToDetails(SavedHostInfo host, out HostDetails? details)
    {
        return Messages.ToDetails(host.Name, host.Kind, host.Address, host.Line, host.Notes, host.FolderId, out details);
    }

    /// <summary>For a file that cannot be parsed, so this looks for an address and takes out what is between the first colon and the last @.</summary>
    private static string WithoutPasswords(string damaged)
    {
        return PasswordInAddress().Replace(damaged, "${start}@");
    }

    [GeneratedRegex("""(?<start>"address"\s*:\s*"([^":\\]|\\.)*):([^"\\]|\\.)*@""", RegexOptions.IgnoreCase | RegexOptions.ExplicitCapture)]
    private static partial Regex PasswordInAddress();
}
