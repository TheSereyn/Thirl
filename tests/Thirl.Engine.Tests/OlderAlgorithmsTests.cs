using System.Text.Json;

namespace Thirl.Engine.Tests;

/// <summary>Sessions with a host for which the user allowed older algorithms.</summary>
[RequiresOpenSshServer]
public sealed class OlderAlgorithmsTests
{
    /// <summary>The usual ciphers need no message check, so a host with an older check needs an older cipher mode as well.</summary>
    private const string PlainCipher = "Ciphers aes256-ctr";

    [Test]
    [Arguments("KexAlgorithms diffie-hellman-group-exchange-sha1", "diffie-hellman-group-exchange-sha1")]
    [Arguments("KexAlgorithms diffie-hellman-group14-sha1", "diffie-hellman-group14-sha1")]
    [Arguments("KexAlgorithms diffie-hellman-group1-sha1", "diffie-hellman-group1-sha1")]
    [Arguments("HostKeyAlgorithms ssh-rsa", "ssh-rsa")]
    [Arguments("Ciphers aes256-cbc", "aes256-cbc")]
    [Arguments("Ciphers aes192-cbc", "aes192-cbc")]
    [Arguments("Ciphers aes128-cbc", "aes128-cbc")]
    [Arguments("Ciphers 3des-cbc", "3des-cbc")]
    [Arguments("MACs hmac-sha1", "hmac-sha1")]
    [Arguments("MACs hmac-sha1-etm@openssh.com", "hmac-sha1-etm@openssh.com")]
    public async Task Open_WhenTheHostOffersOnlyThis_ConnectsAndNamesIt(string option, string name, CancellationToken cancellationToken)
    {
        string[] plain = option.StartsWith("Ciphers", StringComparison.Ordinal) ? [] : ["--option", PlainCipher];
        await using var server = await OpenSshServer.StartAsync(["--option", option, .. plain, "--host-key", "rsa"]);
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(server, cancellationToken, allowsOlderAlgorithms: true);

        await Assert.That(await OlderAlgorithmsOfAsync(engine, session, cancellationToken)).IsEquivalentTo([name]);
        await engine.WriteAsync(session, "echo $((20 + 22))\n", cancellationToken);
        await engine.ReadUntilAsync(session, "42", cancellationToken);
    }

    [Test]
    public async Task Open_WhenTheHostOffersOnlyOlderOnes_NamesEachOnce(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync(
            "--option", "KexAlgorithms diffie-hellman-group14-sha1", "--option", "HostKeyAlgorithms ssh-rsa", "--option", "Ciphers 3des-cbc", "--option", "MACs hmac-sha1", "--host-key", "rsa");
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(server, cancellationToken, allowsOlderAlgorithms: true);

        await Assert.That(await OlderAlgorithmsOfAsync(engine, session, cancellationToken)).IsEquivalentTo(["diffie-hellman-group14-sha1", "ssh-rsa", "3des-cbc", "hmac-sha1"]);
    }

    [Test]
    public async Task Open_WhenTheHostAlsoOffersNewerOnes_UsesThose(CancellationToken cancellationToken)
    {
        // Older ones first, because the order of the host must not matter.
        await using var server = await OpenSshServer.StartAsync(
            "--option", "KexAlgorithms diffie-hellman-group1-sha1,diffie-hellman-group14-sha256",
            "--option", "HostKeyAlgorithms ssh-rsa,rsa-sha2-256",
            "--option", "Ciphers 3des-cbc,aes128-cbc,aes128-ctr",
            "--option", "MACs hmac-sha1,hmac-sha2-256",
            "--host-key", "rsa");
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(server, cancellationToken, allowsOlderAlgorithms: true);

        await Assert.That(await OlderAlgorithmsOfAsync(engine, session, cancellationToken)).IsEmpty();
    }

    [Test]
    public async Task Open_OfAHostWithATrustedRsaKey_AsksForThatKeyBeforeANewerOne(CancellationToken cancellationToken)
    {
        // The other key would look like a changed one, and the user would learn to accept that.
        await using var server = await OpenSshServer.StartAsync("--option", "HostKeyAlgorithms ssh-ed25519,ssh-rsa", "--host-key", "rsa", "--host-key", "ed25519");
        var dataFolder = Directory.CreateTempSubdirectory("thirl-").FullName;
        try
        {
            var key = await OpenSshServer.ScanKeyAsync(server.Port, "rsa", cancellationToken);
            await File.WriteAllTextAsync(Path.Combine(dataFolder, "known_hosts"), $"[127.0.0.1]:{server.Port} {key}\n", cancellationToken);
            await using var engine = new EngineClient(dataFolder);

            var session = await engine.OpenAsync(server.Address, cancellationToken, allowsOlderAlgorithms: true);
            await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
            await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);

            await Assert.That(await OlderAlgorithmsOfAsync(engine, session, cancellationToken)).IsEquivalentTo(["ssh-rsa"]);
        }
        finally
        {
            Directory.Delete(dataFolder, recursive: true);
        }
    }

    private static async Task<IReadOnlyList<string>> OlderAlgorithmsOfAsync(EngineClient engine, string session, CancellationToken cancellationToken)
    {
        var connected = await engine.WaitForAsync(session, "connected", cancellationToken);
        var older = connected.GetProperty("protection").GetProperty("olderAlgorithms");
        return older.ValueKind == JsonValueKind.Null ? [] : [.. older.EnumerateArray().Select(name => name.GetString() ?? "")];
    }
}
