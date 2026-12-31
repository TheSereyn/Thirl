using System.Text.Json.Nodes;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

/// <summary>Signs in to a real server with a password from the vault.</summary>
[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class SavedPasswordSignInTests(OpenSshServer server) : VaultScenario
{
    [Test]
    public async Task ASavedPassword_SignsInAfterARestart_OnceTheVaultIsUnlocked(CancellationToken cancellationToken)
    {
        var passwordId = await SaveAsync(server.Address, server.Password, cancellationToken);
        await using var engine = new EngineClient(DataFolder);
        await Assert.That(await StateAsync(engine, cancellationToken)).IsEqualTo("closed");

        var sessionId = await OpenAsync(engine, server.Address, passwordId, cancellationToken);
        await engine.WaitForAsync(sessionId, "awaitingUnlock", cancellationToken);
        await Assert.That(await engine.RefusalAsync("vault/unlock", new { masterPassword = "something else" }, cancellationToken)).IsEqualTo(ErrorCodes.WrongMasterPassword);
        await engine.CallAsync("vault/unlock", new { masterPassword = Master }, cancellationToken);
        await engine.WaitForAsync(sessionId, "connected", cancellationToken);

        await Assert.That(engine.StatesOf(sessionId)).DoesNotContain("awaitingPassword");
        await Assert.That(await StateAsync(engine, cancellationToken)).IsEqualTo("open");

        // The vault stays open for the next one.
        var second = await OpenAsync(engine, server.Address, passwordId, cancellationToken);
        await engine.WaitForAsync(second, "connected", cancellationToken);
        await Assert.That(engine.StatesOf(second)).DoesNotContain("awaitingUnlock");
        await Assert.That(engine.ChangesOf(sessionId) + engine.ChangesOf(second)).DoesNotContain(server.Password);
    }

    [Test]
    public async Task ASavedPassword_SignsInAgain_AfterTheConnectionDropped(CancellationToken cancellationToken)
    {
        await using var relay = new Relay(server.Port);
        var address = $"{server.User}@127.0.0.1:{relay.Port}";
        var passwordId = await SaveAsync(address, server.Password, cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);
        var sessionId = await OpenAsync(engine, address, passwordId, cancellationToken);
        await engine.WaitForAsync(sessionId, "connected", cancellationToken);

        relay.Break();

        await engine.WaitForAsync(sessionId, "connected", cancellationToken, times: 2);
        await Assert.That(engine.StatesOf(sessionId)).DoesNotContain("awaitingPassword");
    }

    [Test]
    public async Task ARefusedPassword_IsTriedOnce_AndTheUserIsAsked(CancellationToken cancellationToken)
    {
        await using var own = await OpenSshServer.StartAsync();
        var passwordId = await SaveAsync(own.Address, "not the right one", cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);

        var sessionId = await OpenAsync(engine, own.Address, passwordId, cancellationToken);
        var asked = await engine.WaitForAsync(sessionId, "awaitingPassword", cancellationToken);

        await Assert.That(asked.GetProperty("again").GetBoolean()).IsTrue();
        await Assert.That(asked.GetProperty("savedPassword").GetString()).IsEqualTo("refused");
        await engine.CallAsync("session/answerPassword", new { sessionId, password = own.Password }, cancellationToken);
        await engine.WaitForAsync(sessionId, "connected", cancellationToken);
        await Assert.That(own.Log.Split("Failed password").Length - 1).IsEqualTo(1);
    }

    [Test]
    public async Task APasswordForAnotherHost_IsNotSent_WhenTheListWasChangedOutsideThirl(CancellationToken cancellationToken)
    {
        await SaveAsync("admin@switch-1.example.com", server.Password, cancellationToken);
        var list = JsonNode.Parse(await File.ReadAllTextAsync(HostsPath, cancellationToken))!;
        list["hosts"]![0]!["address"] = server.Address;
        await File.WriteAllTextAsync(HostsPath, list.ToJsonString(), cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);
        var host = (await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts")[0];

        var sessionId = await OpenAsync(engine, server.Address, PasswordIdOf(host), cancellationToken);
        var asked = await engine.WaitForAsync(sessionId, "awaitingPassword", cancellationToken);
        await Assert.That(asked.GetProperty("savedPassword").GetString()).IsEqualTo("otherHost");

        // The next edit of that host does not allow it either, because the address before it was not allowed.
        await engine.CallAsync("hosts/change", new { id = IdOf(host), name = "", kind = "ssh", address = "admin@localhost:22", notes = "", passwordId = PasswordIdOf(host) }, cancellationToken);
        await engine.CallAsync("hosts/change", new { id = IdOf(host), name = "", kind = "ssh", address = server.Address, notes = "", passwordId = PasswordIdOf(host) }, cancellationToken);
        var second = await OpenAsync(engine, server.Address, PasswordIdOf(host), cancellationToken);
        await Assert.That((await engine.WaitForAsync(second, "awaitingPassword", cancellationToken)).GetProperty("savedPassword").GetString()).IsEqualTo("otherHost");
    }

    [Test]
    public async Task AChangedAddress_KeepsThePassword_WhenTheVaultIsOpen(CancellationToken cancellationToken)
    {
        var passwordId = await SaveAsync($"{server.User}@switch-1.example.com", server.Password, cancellationToken);
        await using var engine = await UnlockedAsync(cancellationToken);
        var host = (await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts")[0];

        await engine.CallAsync("hosts/change", new { id = IdOf(host), name = "", kind = "ssh", address = server.Address, notes = "", passwordId }, cancellationToken);

        await engine.WaitForAsync(await OpenAsync(engine, server.Address, passwordId, cancellationToken), "connected", cancellationToken);
    }
}
