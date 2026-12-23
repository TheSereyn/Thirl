using System.Text.Json;

namespace Thirl.Engine.Tests;

/// <summary>What Thirl remembers about hosts, across two starts of the engine.</summary>
[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class TrustTests(OpenSshServer server) : IDisposable
{
    private const int WrongState = 1003;

    private readonly string _dataFolder = Directory.CreateTempSubdirectory("thirl-").FullName;

    private string KnownHosts => Path.Combine(_dataFolder, "known_hosts");

    public void Dispose()
    {
        Directory.Delete(_dataFolder, recursive: true);
    }

    [Test]
    public async Task Trust_AfterARestart_DoesNotAskAgain(CancellationToken cancellationToken)
    {
        await TrustAsync(server.Address, "trust", cancellationToken);

        await using var restarted = new EngineClient(_dataFolder);
        var session = await restarted.OpenAsync(server.Address, cancellationToken);

        await restarted.WaitForAsync(session, "awaitingPassword", cancellationToken);
        await Assert.That(restarted.StatesOf(session)).DoesNotContain("awaitingHostKey");
    }

    [Test]
    public async Task Once_WhenConnectingAgain_AsksAgain(CancellationToken cancellationToken)
    {
        await TrustAsync(server.Address, "once", cancellationToken);

        await using var restarted = new EngineClient(_dataFolder);
        var session = await restarted.OpenAsync(server.Address, cancellationToken);

        await restarted.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        await Assert.That(File.Exists(KnownHosts)).IsFalse();
    }

    [Test]
    public async Task Trust_WritesWhatOpenSshReads_ForTheUserOnly(CancellationToken cancellationToken)
    {
        await TrustAsync(server.Address, "trust", cancellationToken);

        var line = await File.ReadAllTextAsync(KnownHosts, cancellationToken);
        await Assert.That(line).IsEqualTo($"[127.0.0.1]:{server.Port} {await ScanAsync("ed25519", cancellationToken)}\n");
        await Assert.That(OperatingSystem.IsWindows() ? default : File.GetUnixFileMode(KnownHosts)).IsEqualTo(UnixFileMode.UserRead | UnixFileMode.UserWrite);
    }

    [Test]
    public async Task Open_WhenTheKeyHasChanged_IsBlockedBeforeSignIn(CancellationToken cancellationToken)
    {
        await using var changed = await ChangeKeyAsync(cancellationToken);
        await using var engine = new EngineClient(_dataFolder);
        var before = await File.ReadAllTextAsync(KnownHosts, cancellationToken);

        var session = await engine.OpenAsync(changed.Address, cancellationToken);
        var blocked = await engine.WaitForAsync(session, "hostKeyChanged", cancellationToken);
        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "cancel" }, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("hostKeyChanged");
        await Assert.That(FingerprintOf(blocked.GetProperty("hostKey"))).IsNotEqualTo(FingerprintOf(blocked.GetProperty("trustedKeys")[0]));
        await Assert.That(await File.ReadAllTextAsync(KnownHosts, cancellationToken)).IsEqualTo(before);
        // Stopped first, so that the log is complete.
        await changed.DisposeAsync();
        await Assert.That(changed.Log).Contains("Renci.SshNet").And.DoesNotContain("userauth-request");
    }

    [Test]
    [Arguments("trust")]
    [Arguments("once")]
    public async Task AnswerHostKey_ForAChangedKeyAsIfItWereNew_IsRefused(string answer, CancellationToken cancellationToken)
    {
        await using var changed = await ChangeKeyAsync(cancellationToken);
        await using var engine = new EngineClient(_dataFolder);
        var session = await engine.OpenAsync(changed.Address, cancellationToken);
        await engine.WaitForAsync(session, "hostKeyChanged", cancellationToken);

        await Assert.That(await engine.RefusalAsync("session/answerHostKey", new { sessionId = session, answer }, cancellationToken)).IsEqualTo(WrongState);

        await Assert.That(engine.StatesOf(session)[^1]).IsEqualTo("hostKeyChanged");
    }

    [Test]
    public async Task Replace_ForAChangedKey_TrustsOnlyTheNewKey(CancellationToken cancellationToken)
    {
        await using var changed = await ChangeKeyAsync(cancellationToken);
        await TrustAsync(changed.Address, "replace", cancellationToken, "hostKeyChanged");

        await using var restarted = new EngineClient(_dataFolder);
        var session = await restarted.OpenAsync(changed.Address, cancellationToken);

        await restarted.WaitForAsync(session, "awaitingPassword", cancellationToken);
        await Assert.That(restarted.StatesOf(session)).DoesNotContain("hostKeyChanged");
        await Assert.That(await File.ReadAllLinesAsync(KnownHosts, cancellationToken)).HasSingleItem();
    }

    [Test]
    public async Task Open_WhenOnlyAnotherTypeOfKeyIsTrusted_AsksForThatTypeFirst(CancellationToken cancellationToken)
    {
        await using var both = await OpenSshServer.StartAsync("--host-key", "ed25519", "--host-key", "rsa");
        await File.WriteAllTextAsync(KnownHosts, $"[127.0.0.1]:{both.Port} {await ScanAsync("rsa", cancellationToken, both.Port)}\n", cancellationToken);
        await using var engine = new EngineClient(_dataFolder);

        var session = await engine.OpenAsync(both.Address, cancellationToken);

        await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
        await Assert.That(engine.StatesOf(session)).DoesNotContain("hostKeyChanged");
    }

    [Test]
    public async Task Open_WhenTheHostNoLongerOffersTheTrustedType_IsBlocked(CancellationToken cancellationToken)
    {
        await using var ecdsa = await OpenSshServer.StartAsync("--host-key", "ecdsa");
        await File.WriteAllTextAsync(KnownHosts, $"[127.0.0.1]:{ecdsa.Port} {await ScanAsync("ed25519", cancellationToken)}\n", cancellationToken);
        await using var engine = new EngineClient(_dataFolder);

        var session = await engine.OpenAsync(ecdsa.Address, cancellationToken);

        var blocked = await engine.WaitForAsync(session, "hostKeyChanged", cancellationToken);
        await Assert.That(blocked.GetProperty("trustedKeys")[0].GetProperty("type").GetString()).IsEqualTo("ssh-ed25519");
        await Assert.That(blocked.GetProperty("hostKey").GetProperty("type").GetString()).IsEqualTo("ecdsa-sha2-nistp256");
    }

    [Test]
    [Arguments("trust")]
    [Arguments("once")]
    public async Task AnswerHostKey_WhenAnotherKeyWasTrustedMeanwhile_AsksAboutAChangedKey(string answer, CancellationToken cancellationToken)
    {
        await using var fresh = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient(_dataFolder);
        var session = await engine.OpenAsync(fresh.Address, cancellationToken);
        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        // As a second window of Thirl does.
        var other = $"[127.0.0.1]:{fresh.Port} {await ScanAsync("ed25519", cancellationToken)}\n";
        await File.WriteAllTextAsync(KnownHosts, other, cancellationToken);

        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer }, cancellationToken);

        await engine.WaitForAsync(session, "hostKeyChanged", cancellationToken);
        await Assert.That(await File.ReadAllTextAsync(KnownHosts, cancellationToken)).IsEqualTo(other);
    }

    [Test]
    public async Task Trust_FromTwoEnginesAtOnce_KeepsBothHosts(CancellationToken cancellationToken)
    {
        await using var other = await OpenSshServer.StartAsync();

        await Task.WhenAll(
            TrustAsync(server.Address, "trust", cancellationToken),
            TrustAsync(other.Address, "trust", cancellationToken));

        await Assert.That(await File.ReadAllLinesAsync(KnownHosts, cancellationToken)).Count().IsEqualTo(2);
    }

    [Test]
    public async Task Open_WhenOthersCanReadTheFile_TakesThatAway(CancellationToken cancellationToken)
    {
        await TrustAsync(server.Address, "trust", cancellationToken);
        if (!OperatingSystem.IsWindows())
        {
            File.SetUnixFileMode(KnownHosts, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.OtherRead);
            await using var engine = new EngineClient(_dataFolder);
            var session = await engine.OpenAsync(server.Address, cancellationToken);
            await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);

            await Assert.That(File.GetUnixFileMode(KnownHosts)).IsEqualTo(UnixFileMode.UserRead | UnixFileMode.UserWrite);
        }
    }

    [Test]
    public async Task Open_OnAnotherPort_IsNotTrusted(CancellationToken cancellationToken)
    {
        await TrustAsync(server.Address, "trust", cancellationToken);
        await using var other = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient(_dataFolder);

        var session = await engine.OpenAsync(other.Address, cancellationToken);

        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
    }

    [Test]
    [Arguments("damaged")]
    [Arguments("unreadable")]
    public async Task Open_WhenTheFileCannotBeUsed_ConnectsToNothing(string problem, CancellationToken cancellationToken)
    {
        await using var fresh = await OpenSshServer.StartAsync();
        if (problem == "damaged")
        {
            await File.WriteAllTextAsync(KnownHosts, "[127.0.0.1]:22 ssh-ed25519 AAAAC3Nz", cancellationToken);
        }
        else
        {
            // Also for a user who may read everything.
            Directory.CreateDirectory(KnownHosts);
        }

        await using var engine = new EngineClient(_dataFolder);
        var session = await engine.OpenAsync(fresh.Address, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("trustedHostsUnavailable");
        await fresh.DisposeAsync();
        await Assert.That(fresh.Log).DoesNotContain("Renci.SshNet");
    }

    /// <summary>Trusts one server, stops it, and starts another with another key on the same port.</summary>
    private async Task<OpenSshServer> ChangeKeyAsync(CancellationToken cancellationToken)
    {
        await using var first = await OpenSshServer.StartAsync();
        await TrustAsync(first.Address, "trust", cancellationToken);
        await first.DisposeAsync();
        return await OpenSshServer.StartAsync("--port", $"{first.Port}");
    }

    /// <summary>Answers the question about the key, and waits until the host asks for a password.</summary>
    private async Task TrustAsync(string address, string answer, CancellationToken cancellationToken, string question = "awaitingHostKey")
    {
        await using var engine = new EngineClient(_dataFolder);
        var session = await engine.OpenAsync(address, cancellationToken);
        await engine.WaitForAsync(session, question, cancellationToken);
        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer }, cancellationToken);
        await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
    }

    private Task<string> ScanAsync(string type, CancellationToken cancellationToken, int? port = null)
    {
        return OpenSshServer.ScanKeyAsync(port ?? server.Port, type, cancellationToken);
    }

    private static string? FingerprintOf(JsonElement key)
    {
        return key.GetProperty("fingerprint").GetString();
    }
}
