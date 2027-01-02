using System.Text;
using System.Text.Json;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

/// <summary>The vault in Thirl's data folder, and the hosts that refer to it.</summary>
public sealed class VaultTests : VaultScenario
{
    private const int InvalidParams = -32602;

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
    public async Task AHost_CanHaveAPasswordThatIsThereAlready(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);
        await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        var first = await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "admin@switch-1.example.com", notes = "", newPassword = "s3cret", passwordName = " Lab " }, cancellationToken);
        var passwordId = PasswordIdOf(first.GetProperty("hosts")[0]);
        var list = await PasswordsAsync(engine, cancellationToken);
        await Assert.That(list.GetArrayLength()).IsEqualTo(1);
        await Assert.That(list[0].GetProperty("name").GetString()).IsEqualTo("Lab");
        await Assert.That(list.GetRawText()).DoesNotContain("s3cret");

        // For a new host, and for one that asked each time.
        await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "admin@switch-2.example.com", notes = "", passwordId }, cancellationToken);
        var third = (await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "admin@switch-3.example.com", notes = "" }, cancellationToken)).GetProperty("hosts")[2];
        var changed = await engine.CallAsync("hosts/change", new { id = IdOf(third), name = "", kind = "ssh", address = "admin@switch-3.example.com", notes = "", passwordId }, cancellationToken);

        await Assert.That(changed.GetProperty("hosts").EnumerateArray().Select(PasswordIdOf).Distinct()).HasSingleItem();
        await Assert.That((await PasswordsAsync(engine, cancellationToken)).GetArrayLength()).IsEqualTo(1);
    }

    [Test]
    public async Task APassword_ThatCannotBeChosenOrNamed_LeavesTheHostsAsTheyAre(CancellationToken cancellationToken)
    {
        await SaveAsync("admin@switch-1.example.com", "s3cret", cancellationToken);
        await using var engine = new EngineClient(DataFolder);
        await Assert.That(await engine.RefusalAsync("vault/listPasswords", new { }, cancellationToken)).IsEqualTo(ErrorCodes.VaultClosed);
        var unknown = new { name = "", kind = "ssh", address = "admin@switch-2.example.com", notes = "", passwordId = "nothing" };
        await Assert.That(await engine.RefusalAsync("hosts/add", unknown, cancellationToken)).IsEqualTo(ErrorCodes.VaultClosed);
        await engine.CallAsync("vault/unlock", new { masterPassword = Master }, cancellationToken);

        await Assert.That(await engine.RefusalAsync("hosts/add", unknown, cancellationToken)).IsEqualTo(ErrorCodes.UnknownPassword);
        var taken = new { name = "", kind = "ssh", address = "admin@switch-2.example.com", notes = "", newPassword = "other", passwordName = "ADMIN@switch-1.example.com" };
        await Assert.That(await engine.RefusalAsync("hosts/add", taken, cancellationToken)).IsEqualTo(ErrorCodes.PasswordNameTaken);

        await Assert.That((await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts").GetArrayLength()).IsEqualTo(1);
        await Assert.That((await PasswordsAsync(engine, cancellationToken)).GetArrayLength()).IsEqualTo(1);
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
    [Arguments("hosts/add", """{"name":"","kind":"ssh","address":"switch-1.example.com","notes":"","newPassword":"s3cret","passwordName":" "}""", -32602)]
    [Arguments("hosts/add", """{"name":"","kind":"ssh","address":"switch-1.example.com","notes":"","passwordName":"Lab"}""", -32602)]
    [Arguments("hosts/add", """{"name":"","kind":"ssh","address":"switch-1.example.com","notes":"","passwordId":"one","newPassword":"s3cret"}""", -32602)]
    [Arguments("vault/listPasswords", "{}", ErrorCodes.VaultMissing)]
    [Arguments("session/useSavedPassword", """{"sessionId":"nobody","isHostConfirmed":true}""", ErrorCodes.UnknownSession)]
    [Arguments("session/skipSavedPassword", """{"sessionId":"nobody"}""", ErrorCodes.UnknownSession)]
    public async Task ACall_ThatCannotBeRight_IsRefused(string method, string request, int code, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);

        await Assert.That(await engine.RefusalAsync(method, JsonSerializer.Deserialize<JsonElement>(request), cancellationToken)).IsEqualTo(code);

        await Assert.That(File.Exists(VaultPath)).IsFalse();
    }

    [Test]
    public async Task ASavedPassword_CanBeRenamedAndReplaced_AndIsNeverShown(CancellationToken cancellationToken)
    {
        var id = await SaveAsync("admin@switch-1.example.com", "s3cret", cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);
        await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "admin@switch-2.example.com", notes = "", newPassword = "other", passwordName = "Office" }, cancellationToken);

        await engine.CallAsync("vault/renamePassword", new { id, name = " Lab " }, cancellationToken);
        await engine.CallAsync("vault/replacePassword", new { id, password = "n3w s3cret" }, cancellationToken);

        var list = await PasswordsAsync(engine, cancellationToken);
        await Assert.That(list.EnumerateArray().Select(password => password.GetProperty("name").GetString()!)).IsEquivalentTo(["Lab", "Office"]);
        await Assert.That(list.GetRawText()).DoesNotContain("s3cret");
        await Assert.That(await engine.RefusalAsync("vault/renamePassword", new { id, name = "OFFICE" }, cancellationToken)).IsEqualTo(ErrorCodes.PasswordNameTaken);
        await Assert.That(await engine.RefusalAsync("vault/renamePassword", new { id, name = " " }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("vault/renamePassword", new { id = "nothing", name = "New" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownPassword);
        await Assert.That(await engine.RefusalAsync("vault/replacePassword", new { id, password = "" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("vault/replacePassword", new { id = "nothing", password = "new" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownPassword);
    }

    [Test]
    public async Task ADeletedPassword_IsGoneFromItsHosts_AndOnlyFromThose(CancellationToken cancellationToken)
    {
        var passwordId = await SaveAsync("admin@switch-1.example.com", "s3cret", cancellationToken);
        await using (var closed = new EngineClient(DataFolder))
        {
            await Assert.That(await closed.RefusalAsync("vault/deletePassword", new { id = passwordId }, cancellationToken)).IsEqualTo(ErrorCodes.VaultClosed);
        }

        await using var engine = await UnlockedAsync(cancellationToken);
        await engine.CallAsync("hosts/add", new { name = "Second", kind = "ssh", address = "admin@switch-2.example.com", notes = "", passwordId }, cancellationToken);
        await engine.CallAsync("hosts/add", Host("admin@switch-3.example.com", "other"), cancellationToken);

        // The user was told of one host.
        await Assert.That(await engine.RefusalAsync("vault/deletePassword", new { id = passwordId, hosts = 1 }, cancellationToken)).IsEqualTo(ErrorCodes.HostChanged);

        var list = await engine.CallAsync("vault/deletePassword", new { id = passwordId, hosts = 2 }, cancellationToken);

        var left = (await PasswordsAsync(engine, cancellationToken)).EnumerateArray().Select(IdOf).ToList();
        await Assert.That(left).HasSingleItem();
        string[] expected = ["", "", left[0]];
        await Assert.That(list.GetProperty("hosts").EnumerateArray().Select(host => host.TryGetProperty("passwordId", out var id) ? id.GetString() ?? "" : "")).IsEquivalentTo(expected);
        await Assert.That(await File.ReadAllTextAsync(HostsPath, cancellationToken)).DoesNotContain(passwordId);
    }

    [Test]
    public async Task APassword_CanBeDeleted_WhileTheListOfHostsIsDamaged(CancellationToken cancellationToken)
    {
        var passwordId = await SaveAsync("admin@switch-1.example.com", "s3cret", cancellationToken);
        await File.WriteAllTextAsync(HostsPath, "{", cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);

        await Assert.That(await engine.RefusalAsync("vault/deletePassword", new { id = passwordId }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);

        await Assert.That((await PasswordsAsync(engine, cancellationToken)).GetArrayLength()).IsEqualTo(0);
        await Assert.That(await File.ReadAllTextAsync(HostsPath, cancellationToken)).IsEqualTo("{");
    }

    [Test]
    public async Task TheMasterPassword_CanBeChanged_WithTheCurrentOne(CancellationToken cancellationToken)
    {
        const string NewMaster = "staple battery horse";
        var passwordId = await SaveAsync("admin@switch-1.example.com", "s3cret", cancellationToken);
        await using (var engine = new EngineClient(DataFolder))
        {
            await Assert.That(await engine.RefusalAsync("vault/changeMasterPassword", new { current = "not the right one", wanted = NewMaster }, cancellationToken)).IsEqualTo(ErrorCodes.WrongMasterPassword);
            await Assert.That(await engine.RefusalAsync("vault/changeMasterPassword", new { current = Master, wanted = "short" }, cancellationToken)).IsEqualTo(ErrorCodes.MasterPasswordTooShort);
            await Assert.That(await engine.RefusalAsync("vault/changeMasterPassword", new { current = Master, wanted = new string('x', 1025) }, cancellationToken)).IsEqualTo(InvalidParams);
            await engine.CallAsync("vault/changeMasterPassword", new { current = Master, wanted = NewMaster }, cancellationToken);
            await Assert.That(await StateAsync(engine, cancellationToken)).IsEqualTo("open");
        }

        await using var second = new EngineClient(DataFolder);
        await Assert.That(await second.RefusalAsync("vault/unlock", new { masterPassword = Master }, cancellationToken)).IsEqualTo(ErrorCodes.WrongMasterPassword);
        await second.CallAsync("vault/unlock", new { masterPassword = NewMaster }, cancellationToken);
        await Assert.That(IdOf((await PasswordsAsync(second, cancellationToken))[0])).IsEqualTo(passwordId);
    }
}
