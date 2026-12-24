using System.Text.Json;

namespace Thirl.Engine.Tests;

/// <summary>What Thirl remembers about how the user wants it, across two starts of the engine.</summary>
public sealed class SettingsTests : IDisposable
{
    private const int SettingsUnavailable = 1008;

    private readonly string _dataFolder = Directory.CreateTempSubdirectory("thirl-").FullName;

    private string SettingsFile => Path.Combine(_dataFolder, "settings.json");

    public void Dispose()
    {
        Directory.Delete(_dataFolder, recursive: true);
    }

    [Test]
    public async Task Read_WithoutAFile_GivesTheDefaults(CancellationToken cancellationToken)
    {
        var settings = await ReadAsync(cancellationToken);

        await Assert.That(settings.GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsFalse();
        await Assert.That(settings.GetProperty("isUnreadable").GetBoolean()).IsFalse();
        await Assert.That(File.Exists(SettingsFile)).IsFalse();
    }

    [Test]
    public async Task KeepPasswords_IsOn_UntilTheUserSwitchesItOff(CancellationToken cancellationToken)
    {
        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("keepPasswords").GetBoolean()).IsTrue();
        await File.WriteAllTextAsync(SettingsFile, """{"keepPasswords": "no"}""", cancellationToken);
        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("keepPasswords").GetBoolean()).IsTrue();

        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("settings/change", new { keepPasswords = false }, cancellationToken);
        }

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("keepPasswords").GetBoolean()).IsFalse();
    }

    [Test]
    public async Task Change_AfterARestart_IsRemembered(CancellationToken cancellationToken)
    {
        await ChangeAsync(true, cancellationToken);
        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsTrue();

        await ChangeAsync(false, cancellationToken);
        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsFalse();
    }

    [Test]
    public async Task Change_WritesAFile_ForTheUserOnly(CancellationToken cancellationToken)
    {
        await ChangeAsync(true, cancellationToken);

        using var file = JsonDocument.Parse(await File.ReadAllTextAsync(SettingsFile, cancellationToken));
        await Assert.That(file.RootElement.GetProperty("screenReaderMode").GetBoolean()).IsTrue();
        await Assert.That(OperatingSystem.IsWindows() ? default : File.GetUnixFileMode(SettingsFile)).IsEqualTo(OperatingSystem.IsWindows() ? default : UnixFileMode.UserRead | UnixFileMode.UserWrite);
    }

    [Test]
    [Arguments("")]
    [Arguments("{\"screenReaderMode\": tr")]
    [Arguments("[]")]
    [Arguments("null")]
    [Arguments("{\"screenReaderMode\": true, \"screenReaderMode\": false}")]
    public async Task Read_OfADamagedFile_GivesTheDefaultsAndSaysSo(string text, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(SettingsFile, text, cancellationToken);

        var settings = await ReadAsync(cancellationToken);

        await Assert.That(settings.GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsFalse();
        await Assert.That(settings.GetProperty("isUnreadable").GetBoolean()).IsTrue();
        await Assert.That(await File.ReadAllTextAsync(SettingsFile, cancellationToken)).IsEqualTo(text);
    }

    [Test]
    public async Task Read_WhenTheFileCannotBeOpened_GivesTheDefaultsAndSaysSo(CancellationToken cancellationToken)
    {
        // A folder in its place, because the tests can run as a user whom no permission stops.
        Directory.CreateDirectory(SettingsFile);

        var settings = await ReadAsync(cancellationToken);

        await Assert.That(settings.GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsFalse();
        await Assert.That(settings.GetProperty("isUnreadable").GetBoolean()).IsTrue();
        await using var engine = new EngineClient(_dataFolder);
        await Assert.That(await engine.RefusalAsync("settings/change", new { screenReaderMode = true }, cancellationToken)).IsEqualTo(SettingsUnavailable);
    }

    [Test]
    [Arguments("\"yes\"")]
    [Arguments("1")]
    [Arguments("null")]
    [Arguments("{}")]
    public async Task Read_OfAValueOutOfRange_GivesItsDefault(string value, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(SettingsFile, $$"""{"screenReaderMode": {{value}}}""", cancellationToken);

        var settings = await ReadAsync(cancellationToken);

        await Assert.That(settings.GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsFalse();
        await Assert.That(settings.GetProperty("isUnreadable").GetBoolean()).IsFalse();
    }

    [Test]
    public async Task Change_OfAFileWithAnUnknownSetting_KeepsIt(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(SettingsFile, """{"fromANewerThirl": [1, 2]}""", cancellationToken);

        await ChangeAsync(true, cancellationToken);

        using var file = JsonDocument.Parse(await File.ReadAllTextAsync(SettingsFile, cancellationToken));
        await Assert.That(file.RootElement.GetProperty("fromANewerThirl").GetArrayLength()).IsEqualTo(2);
        await Assert.That(file.RootElement.GetProperty("screenReaderMode").GetBoolean()).IsTrue();
    }

    [Test]
    public async Task Change_OfADamagedFile_KeepsACopyOfIt(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(SettingsFile, "{ damaged", cancellationToken);

        await ChangeAsync(true, cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsTrue();
        await Assert.That(await File.ReadAllTextAsync(SettingsFile + ".damaged", cancellationToken)).IsEqualTo("{ damaged");
    }

    [Test]
    public async Task Change_OfAFileThatIsNotText_KeepsACopyOfIt(CancellationToken cancellationToken)
    {
        byte[] bytes = [0x7b, 0xff, 0x7d];
        await File.WriteAllBytesAsync(SettingsFile, bytes, cancellationToken);
        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("isUnreadable").GetBoolean()).IsTrue();

        await ChangeAsync(true, cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("isUnreadable").GetBoolean()).IsFalse();
        await Assert.That(await File.ReadAllBytesAsync(SettingsFile + ".damaged", cancellationToken)).IsEquivalentTo(bytes);
    }

    [Test]
    public async Task Change_WhileTheEngineStops_IsStillSaved(CancellationToken cancellationToken)
    {
        var engine = new EngineClient(_dataFolder);
        Task change;
        Task stopping;
        // Holds up the change, as another running copy of Thirl can.
        await using (new FileStream(SettingsFile + ".lock", FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
        {
            change = engine.CallAsync("settings/change", new { screenReaderMode = true }, cancellationToken);
            // The engine takes calls in order, so it has the change once it answers this.
            await engine.CallAsync("engine/hello", new { protocolVersion = Contracts.Protocol.Version }, cancellationToken);
            stopping = engine.DisposeAsync().AsTask();
        }

        await stopping;
        await Assert.That(() => change).ThrowsException();
        await Assert.That(File.Exists(SettingsFile)).IsTrue();
    }

    [Test]
    public async Task Change_WithoutAnything_ChangesNothing(CancellationToken cancellationToken)
    {
        await ChangeAsync(true, cancellationToken);

        await using var engine = new EngineClient(_dataFolder);
        await engine.CallAsync("settings/change", new { }, cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("settings").GetProperty("screenReaderMode").GetBoolean()).IsTrue();
    }

    [Test]
    public async Task Read_WithoutAFile_GivesTheLookOfThirl(CancellationToken cancellationToken)
    {
        await Assert.That(await ReadLookAsync(cancellationToken)).IsEqualTo(("thirl", "", 14, 1.2));
    }

    [Test]
    [Arguments("thirl", "Fira Code", 8, 1.0)]
    [Arguments("gruvboxDark", "", 14, 1.2)]
    [Arguments("dracula", "Iosevka Term, 'SS04'", 32, 2.0)]
    [Arguments("highContrast", "等距更纱黑体", 20, 1.35)]
    public async Task Change_OfTheLook_IsRemembered(string terminalScheme, string terminalFont, int terminalFontSize, double terminalLineHeight, CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("settings/change", new { terminalScheme, terminalFont, terminalFontSize, terminalLineHeight }, cancellationToken);
        }

        await Assert.That(await ReadLookAsync(cancellationToken)).IsEqualTo((terminalScheme, terminalFont, terminalFontSize, terminalLineHeight));
    }

    [Test]
    [Arguments("""{"terminalScheme": "solarized", "terminalFont": 5, "terminalFontSize": 7, "terminalLineHeight": 0.9}""")]
    [Arguments("""{"terminalScheme": 1, "terminalFont": "a\u0007b", "terminalFontSize": 33, "terminalLineHeight": 2.1}""")]
    [Arguments("""{"terminalScheme": "1", "terminalFont": null, "terminalFontSize": 14.5, "terminalLineHeight": null}""")]
    [Arguments("""{"terminalScheme": {}, "terminalFont": [], "terminalFontSize": "20", "terminalLineHeight": "1.5"}""")]
    [Arguments("""{"terminalScheme": "thirl, dracula", "terminalFontSize": 99999999999, "terminalLineHeight": 1e999}""")]
    public async Task Read_OfALookOutOfRange_GivesTheDefaults(string text, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(SettingsFile, text, cancellationToken);

        await Assert.That(await ReadLookAsync(cancellationToken)).IsEqualTo(("thirl", "", 14, 1.2));
        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("isUnreadable").GetBoolean()).IsFalse();
    }

    [Test]
    public async Task Read_OfATooLongFont_GivesTheDefault(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(SettingsFile, $$"""{"terminalFont": "{{new string('a', 101)}}", "terminalFontSize": 20}""", cancellationToken);

        await Assert.That(await ReadLookAsync(cancellationToken)).IsEqualTo(("thirl", "", 20, 1.2));
    }

    [Test]
    public async Task Change_ToAValueOutOfRange_IsRefusedAndChangesNothing(CancellationToken cancellationToken)
    {
        const int InvalidParams = -32602;
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("settings/change", new { terminalFontSize = 7 }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("settings/change", new { terminalFontSize = 33 }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("settings/change", new { terminalLineHeight = 0.9 }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("settings/change", new { terminalLineHeight = 2.1 }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("settings/change", new { terminalFont = "a\nb" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("settings/change", new { terminalFont = new string('a', 101), screenReaderMode = true }, cancellationToken)).IsEqualTo(InvalidParams);
        await engine.RefusalAsync("settings/change", new { terminalScheme = "solarized" }, cancellationToken);

        await Assert.That(File.Exists(SettingsFile)).IsFalse();
    }

    private async Task<(string? Scheme, string? Font, int Size, double LineHeight)> ReadLookAsync(CancellationToken cancellationToken)
    {
        var settings = (await ReadAsync(cancellationToken)).GetProperty("settings");
        return (settings.GetProperty("terminalScheme").GetString(), settings.GetProperty("terminalFont").GetString(), settings.GetProperty("terminalFontSize").GetInt32(), settings.GetProperty("terminalLineHeight").GetDouble());
    }

    private async Task<JsonElement> ReadAsync(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        return await engine.CallAsync("settings/read", null, cancellationToken);
    }

    private async Task ChangeAsync(bool screenReaderMode, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        await engine.CallAsync("settings/change", new { screenReaderMode }, cancellationToken);
    }
}
