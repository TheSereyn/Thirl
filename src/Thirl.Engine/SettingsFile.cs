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
    private const string KeepPasswords = "keepPasswords";
    private const string TerminalScheme = "terminalScheme";
    private const string TerminalFont = "terminalFont";
    private const string TerminalFontSize = "terminalFontSize";
    private const string TerminalLineHeight = "terminalLineHeight";

    private const int DefaultFontSize = 14;
    private const double DefaultLineHeight = 1.2;
    private const int LongestFontName = 100;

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
    /// <exception cref="ArgumentException">A value is out of range. Nothing changes then.</exception>
    /// <exception cref="IOException">The file cannot be read or written.</exception>
    /// <exception cref="UnauthorizedAccessException">The user may not read or write the file.</exception>
    public Task ChangeAsync(ChangeSettingsRequest request, CancellationToken cancellationToken)
    {
        if (request.TerminalFont is { } font && !IsFontName(font))
        {
            throw new ArgumentException("The font is not valid.", nameof(request));
        }

        if (request.TerminalFontSize is { } size && !IsFontSize(size))
        {
            throw new ArgumentException("The size of the font is not valid.", nameof(request));
        }

        if (request.TerminalLineHeight is { } lineHeight && !IsLineHeight(lineHeight))
        {
            throw new ArgumentException("The height of a line is not valid.", nameof(request));
        }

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

                if (request.KeepPasswords is { } keepPasswords)
                {
                    values[KeepPasswords] = keepPasswords;
                }

                if (request.TerminalScheme is { } scheme)
                {
                    values[TerminalScheme] = NameOf(scheme);
                }

                if (request.TerminalFont is { } font)
                {
                    values[TerminalFont] = font;
                }

                if (request.TerminalFontSize is { } size)
                {
                    values[TerminalFontSize] = size;
                }

                if (request.TerminalLineHeight is { } lineHeight)
                {
                    values[TerminalLineHeight] = lineHeight;
                }

                return values.ToJsonString(_format) + "\n";
            },
            cancellationToken,
            startAgain: true);
    }

    private static SettingsInfo ToSettings(JsonObject values)
    {
        var scheme = Find<string>(values, TerminalScheme);
        return new SettingsInfo(
            Find<bool>(values, ScreenReaderMode),
            // Null, and not false, when there is no usable value.
            Find<bool?>(values, KeepPasswords) ?? true,
            Enum.GetValues<Contracts.TerminalScheme>().FirstOrDefault(one => NameOf(one) == scheme),
            Find<string>(values, TerminalFont) is { } font && IsFontName(font) ? font : "",
            Find<int>(values, TerminalFontSize) is var size && IsFontSize(size) ? size : DefaultFontSize,
            Find<double>(values, TerminalLineHeight) is var lineHeight && IsLineHeight(lineHeight) ? lineHeight : DefaultLineHeight);
    }

    private static T? Find<T>(JsonObject values, string name)
    {
        return values[name] is JsonValue value && value.TryGetValue(out T? found) ? found : default;
    }

    private static string NameOf(Contracts.TerminalScheme scheme)
    {
        return JsonNamingPolicy.CamelCase.ConvertName(scheme.ToString());
    }

    private static bool IsFontName(string name)
    {
        return name.Length <= LongestFontName && !name.Any(char.IsControl);
    }

    private static bool IsFontSize(int size)
    {
        return size is >= 8 and <= 32;
    }

    private static bool IsLineHeight(double lineHeight)
    {
        return lineHeight is >= 1 and <= 2;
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
