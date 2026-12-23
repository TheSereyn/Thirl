using System.Text.Json;
using System.Text.Json.Nodes;
using Thirl.Contracts;

namespace Thirl.Engine;

/// <summary>
/// The file <c>settings.json</c> in Thirl's data folder. The user can edit it, so each value is checked by itself:
/// one that cannot be right gives its default, and one that this version does not know stays in the file.
/// </summary>
internal sealed class SettingsFile(string dataFolder) : IAsyncDisposable
{
    private const string ScreenReaderMode = "screenReaderMode";

    private static readonly JsonSerializerOptions _format = new() { WriteIndented = true };

    private readonly PrivateTextFile _file = new(dataFolder, "settings.json");
    private readonly Lock _gate = new();

    /// <summary>Completes once every change so far is saved or has failed.</summary>
    private Task _changes = Task.CompletedTask;

    /// <summary>Never fails on the file, because Thirl must start without it.</summary>
    public async Task<ReadSettingsResponse> ReadAsync(CancellationToken cancellationToken)
    {
        try
        {
            return new ReadSettingsResponse(ToSettings(Parse(await _file.ReadAsync(cancellationToken))), IsUnreadable: false);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException or FormatException)
        {
            return new ReadSettingsResponse(ToSettings([]), IsUnreadable: true);
        }
    }

    /// <summary>Changes what the request holds. A damaged file is kept beside the new one.</summary>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    public Task ChangeAsync(ChangeSettingsRequest request, CancellationToken cancellationToken)
    {
        var change = WriteAsync(request, cancellationToken);
        lock (_gate)
        {
            _changes = Task.WhenAll(_changes, change);
        }

        return change;
    }

    /// <summary>Waits for the changes that are under way, so that closing Thirl right after one does not lose it.</summary>
    public async ValueTask DisposeAsync()
    {
        // Whoever asked for a change already knows that it failed.
        await _changes.ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
    }

    private Task WriteAsync(ChangeSettingsRequest request, CancellationToken cancellationToken)
    {
        return _file.ChangeAsync(
            text =>
            {
                var values = Parse(text);
                if (request.ScreenReaderMode is { } screenReaderMode)
                {
                    values[ScreenReaderMode] = screenReaderMode;
                }

                return values.ToJsonString(_format) + "\n";
            },
            cancellationToken,
            startAgain: true);
    }

    private static SettingsInfo ToSettings(JsonObject values)
    {
        return new SettingsInfo(values[ScreenReaderMode] is JsonValue value && value.TryGetValue(out bool isOn) && isOn);
    }

    private static JsonObject Parse(string? text)
    {
        if (text is null)
        {
            return [];
        }

        try
        {
            // Of two values with one name, nobody knows which one the user meant.
            var options = new JsonDocumentOptions { AllowDuplicateProperties = false };
            return JsonNode.Parse(text, documentOptions: options) as JsonObject ?? throw new FormatException("The settings are not an object.");
        }
        catch (JsonException error)
        {
            throw new FormatException("The settings are not JSON.", error);
        }
    }
}
