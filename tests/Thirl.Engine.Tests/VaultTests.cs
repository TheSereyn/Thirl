using System.Text;
using System.Text.Json;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

/// <summary>The vault in Thirl's data folder, and the hosts that refer to it.</summary>
public sealed class VaultTests : VaultScenario
{
    [Test]
    public async Task ASavedPassword_IsOnlyInTheVault(CancellationToken cancellationToken)
    {
        const string Password = "s3cr3t-w0rd";
        var passwordId = await SaveAsync("admin@switch-1.example.com", Password, cancellationToken);
        await using (var engine = new EngineClient(DataFolder))
        {
            var read = await engine.CallAsync("hosts/read", null, cancellationToken);
            await Assert.That(read.GetProperty("hosts")[0].GetProperty("passwordId").GetString()).IsEqualTo(passwordId);
            await Assert.That(read.GetRawText()).DoesNotContain(Password);
        }

        foreach (var file in Directory.GetFiles(DataFolder))
        {
            var text = Encoding.Latin1.GetString(await File.ReadAllBytesAsync(file, cancellationToken));
            await Assert.That(text).DoesNotContain(Password);
            await Assert.That(text).DoesNotContain(Master);
            await Assert.That(OperatingSystem.IsWindows() || File.GetUnixFileMode(file) == (UnixFileMode.UserRead | UnixFileMode.UserWrite)).IsTrue();
        }

        // No half-written file stays.
        await Assert.That(Directory.GetFiles(DataFolder).Select(file => Path.GetFileName(file))).IsEquivalentTo(["hosts.json", "hosts.json.lock", "vault", "vault.lock"]);
    }

    [Test]
    public async Task SavingAPassword_WithoutAnOpenVault_SavesNothing(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(DataFolder))
        {
            await Assert.That(await StateAsync(engine, cancellationToken)).IsEqualTo("none");
            await Assert.That(await engine.RefusalAsync("hosts/add", Host("admin@switch-1.example.com", "s3cret"), cancellationToken)).IsEqualTo(ErrorCodes.VaultMissing);
            await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        }

        await using var second = new EngineClient(DataFolder);
        await Assert.That(await second.RefusalAsync("hosts/add", Host("admin@switch-1.example.com", "s3cret"), cancellationToken)).IsEqualTo(ErrorCodes.VaultClosed);
        await Assert.That(File.Exists(HostsPath)).IsFalse();
    }

    [Test]
    public async Task AHost_ThatCannotBeSaved_LeavesNoPasswordBehind(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);
        await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        var size = new FileInfo(VaultPath).Length;

        await Assert.That(await engine.RefusalAsync("hosts/change", new { id = "nobody", name = "", kind = "ssh", address = "admin@switch-1.example.com", notes = "", newPassword = new string('x', 4000) }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);

        await Assert.That(new FileInfo(VaultPath).Length).IsEqualTo(size);
    }

    [Test]
    public async Task ADamagedVault_IsReported_AndNeverOverwritten(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(VaultPath, "This is not a vault.", cancellationToken);
        await using var engine = new EngineClient(DataFolder);

        await Assert.That(await StateAsync(engine, cancellationToken)).IsEqualTo("damaged");
        await Assert.That(await engine.RefusalAsync("vault/create", new { masterPassword = Master }, cancellationToken)).IsEqualTo(ErrorCodes.VaultDamaged);
        await Assert.That(await engine.RefusalAsync("vault/unlock", new { masterPassword = Master }, cancellationToken)).IsEqualTo(ErrorCodes.VaultDamaged);
        await Assert.That(await engine.RefusalAsync("hosts/add", Host("admin@switch-1.example.com", "s3cret"), cancellationToken)).IsEqualTo(ErrorCodes.VaultDamaged);
        await Assert.That(await File.ReadAllTextAsync(VaultPath, cancellationToken)).IsEqualTo("This is not a vault.");
    }

    [Test]
    [Arguments("vault/create", """{"masterPassword":"short"}""", ErrorCodes.MasterPasswordTooShort)]
    [Arguments("vault/create", """{"masterPassword":null}""", -32000)]
    [Arguments("vault/unlock", """{}""", -32000)]
    [Arguments("hosts/add", """{"name":"","kind":"ssh","address":"switch-1.example.com","notes":"","newPassword":""}""", -32602)]
    [Arguments("hosts/add", """{"name":"","kind":"telnet","address":"switch-1.example.com","notes":"","newPassword":"s3cret"}""", -32602)]
    [Arguments("session/open", """{"kind":"ssh","address":"admin@switch-1.example.com","columns":80,"rows":24,"passwordId":" "}""", -32602)]
    [Arguments("session/open", """{"kind":"telnet","address":"switch-1.example.com","columns":80,"rows":24,"passwordId":"one"}""", -32602)]
    [Arguments("session/skipSavedPassword", """{"sessionId":"nobody"}""", ErrorCodes.UnknownSession)]
    public async Task ACall_ThatCannotBeRight_IsRefused(string method, string request, int code, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);

        await Assert.That(await engine.RefusalAsync(method, JsonSerializer.Deserialize<JsonElement>(request), cancellationToken)).IsEqualTo(code);

        await Assert.That(File.Exists(VaultPath)).IsFalse();
    }
}
