using System.Text.Json;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

/// <summary>Saves the password that a user typed at the sign-in to a real server.</summary>
[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class SaveTypedPasswordTests(OpenSshServer server) : VaultScenario
{
    [Test]
    public async Task ATypedPassword_IsSavedOnceTheVaultIsOpen_AndSignsInTheNextTime(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);
        var hostId = await AddHostAsync(engine, server.Address, cancellationToken);
        var sessionId = await SignInAsync(engine, save: true, cancellationToken);
        await Assert.That(CanSave(await engine.WaitForAsync(sessionId, "connected", cancellationToken))).IsTrue();

        // It waits for the user to make the vault.
        await Assert.That(await engine.RefusalAsync("session/saveTypedPassword", new { sessionId, hostId }, cancellationToken)).IsEqualTo(ErrorCodes.VaultMissing);
        await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        var list = await engine.CallAsync("session/saveTypedPassword", new { sessionId, hostId }, cancellationToken);

        var passwordId = PasswordIdOf(list.GetProperty("hosts")[0]);
        await Assert.That((await PasswordsAsync(engine, cancellationToken))[0].GetProperty("name").GetString()).IsEqualTo(server.Address);
        await engine.WaitForAsync(await OpenAsync(engine, server.Address, passwordId, cancellationToken), "connected", cancellationToken);

        // Only once, and the engine says nothing of the password itself.
        await Assert.That(await engine.RefusalAsync("session/saveTypedPassword", new { sessionId, hostId }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
        await Assert.That(engine.ChangesOf(sessionId) + list).DoesNotContain(server.Password);
    }

    [Test]
    public async Task APasswordThatNobodyWantsToSave_CannotBe(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);
        var hostId = await AddHostAsync(engine, server.Address, cancellationToken);
        await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        var without = await SignInAsync(engine, save: false, cancellationToken);
        await Assert.That(CanSave(await engine.WaitForAsync(without, "connected", cancellationToken))).IsFalse();
        var given = await SignInAsync(engine, save: true, cancellationToken);
        await engine.WaitForAsync(given, "connected", cancellationToken);
        await engine.CallAsync("session/forgetTypedPassword", new { sessionId = given }, cancellationToken);

        foreach (var sessionId in new[] { without, given })
        {
            await Assert.That(await engine.RefusalAsync("session/saveTypedPassword", new { sessionId, hostId }, cancellationToken)).IsEqualTo(ErrorCodes.WrongState);
        }

        await Assert.That((await PasswordsAsync(engine, cancellationToken)).GetArrayLength()).IsEqualTo(0);
    }

    [Test]
    [Arguments("admin@switch-1.example.com")]
    [Arguments("somebody-else")]
    public async Task ATypedPassword_IsNotSavedForAnotherHostOrUser(string other, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);
        var address = other.Contains('@', StringComparison.Ordinal) ? other : server.Address.Replace(server.User, other, StringComparison.Ordinal);
        var hostId = await AddHostAsync(engine, address, cancellationToken);
        await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        var sessionId = await SignInAsync(engine, save: true, cancellationToken);
        await engine.WaitForAsync(sessionId, "connected", cancellationToken);

        await Assert.That(await engine.RefusalAsync("session/saveTypedPassword", new { sessionId, hostId }, cancellationToken)).IsEqualTo(ErrorCodes.HostChanged);
        await Assert.That(await engine.RefusalAsync("session/saveTypedPassword", new { sessionId, hostId = "nobody" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);

        await Assert.That((await PasswordsAsync(engine, cancellationToken)).GetArrayLength()).IsEqualTo(0);
    }

    [Test]
    public async Task AHostWithASavedPassword_KeepsIt(CancellationToken cancellationToken)
    {
        var passwordId = await SaveAsync(server.Address, "another one", cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);
        var host = (await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts")[0];
        var sessionId = await SignInAsync(engine, save: true, cancellationToken);
        await engine.WaitForAsync(sessionId, "connected", cancellationToken);

        await Assert.That(await engine.RefusalAsync("session/saveTypedPassword", new { sessionId, hostId = IdOf(host) }, cancellationToken)).IsEqualTo(ErrorCodes.HostChanged);

        host = (await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts")[0];
        await Assert.That(PasswordIdOf(host)).IsEqualTo(passwordId);
    }

    private static bool CanSave(JsonElement change)
    {
        return change.GetProperty("canSavePassword").GetBoolean();
    }

    private static async Task<string> AddHostAsync(EngineClient engine, string address, CancellationToken cancellationToken)
    {
        var list = await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address, notes = "" }, cancellationToken);
        return IdOf(list.GetProperty("hosts")[0]);
    }

    private async Task<string> SignInAsync(EngineClient engine, bool save, CancellationToken cancellationToken)
    {
        var sessionId = await engine.OpenToPasswordAsync(server, cancellationToken);
        await engine.CallAsync("session/answerPassword", new { sessionId, password = server.Password, save }, cancellationToken);
        return sessionId;
    }
}
