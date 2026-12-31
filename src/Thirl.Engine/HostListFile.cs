using System.Text.Json;
using System.Text.Json.Serialization;
using Thirl.Contracts;
using Thirl.Hosts;

namespace Thirl.Engine;

/// <summary>
/// The file <c>hosts.json</c> in Thirl's data folder. When any part of it cannot be right, all of it counts as
/// damaged. So no host goes missing without a word.
/// </summary>
internal sealed class HostListFile(string dataFolder) : IAsyncDisposable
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

    private readonly PrivateTextFile _file = new(dataFolder, "hosts.json");

    /// <exception cref="IOException">The file cannot be read.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read the file.</exception>
    /// <exception cref="FormatException">The file is damaged.</exception>
    public async Task<HostList> ReadAsync(CancellationToken cancellationToken)
    {
        return Parse(await _file.ReadAsync(cancellationToken));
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
                list = change(Parse(text));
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

    private static HostList Parse(string? text)
    {
        if (text is null)
        {
            return HostList.Empty;
        }

        try
        {
            var list = JsonSerializer.Deserialize<HostListInfo>(text, _format) ?? throw new FormatException("There is no list.");
            return new HostList(list.Hosts.Select(ToHost), (list.Folders ?? []).Select(ToFolder));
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

    private static SavedHost ToHost(SavedHostInfo? host)
    {
        // JSON can hold null where the contract does not.
        return host is not null && Messages.ToDetails(host.Name, host.Kind, host.Address, host.Line, host.Notes, host.FolderId, out var details) is null && details is not null
            ? new SavedHost(host.Id, details)
            : throw new FormatException("A host is not valid.");
    }
}
