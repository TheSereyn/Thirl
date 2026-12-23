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
