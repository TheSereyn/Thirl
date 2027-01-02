using System.Diagnostics;

namespace Thirl.Engine.Tests;

/// <summary>Signing in with a key file, to a real OpenSSH server.</summary>
[RequiresOpenSshServer]
public sealed class KeySignInTests : IDisposable
{
    private const string Passphrase = "open sesame";

    private readonly string _folder = Directory.CreateTempSubdirectory("thirl-").FullName;

    public void Dispose()
    {
        Directory.Delete(_folder, recursive: true);
    }

    [Test]
    [Arguments("ed25519", "", "")]
    [Arguments("ed25519", "", Passphrase)]
    [Arguments("ecdsa", "-b 256", "")]
    [Arguments("ecdsa", "-b 384", Passphrase)]
    [Arguments("ecdsa", "-b 521 -m PEM", "")]
    [Arguments("rsa", "", "")]
    [Arguments("rsa", "", Passphrase)]
    [Arguments("rsa", "-m PEM", Passphrase)]
    [Arguments("rsa", "-m PKCS8", Passphrase)]
    public async Task AKeyFromOpenSsh_SignsIn(string type, string options, string passphrase, CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync(type, cancellationToken, options, passphrase);

        await SignInAsync(path, publicKey, passphrase, cancellationToken);
    }

    [Test]
    [Arguments("ed25519-v2")]
    [Arguments("ed25519-v3")]
    [Arguments("ed25519-v3-encrypted")]
    [Arguments("ecdsa-v3")]
    [Arguments("rsa-v2-encrypted")]
    [Arguments("rsa-v3-encrypted")]
    public async Task AKeyFromPutty_SignsIn(string name, CancellationToken cancellationToken)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Keys", $"{name}.ppk");
        var lines = await File.ReadAllLinesAsync(path, cancellationToken);
        var start = Array.FindIndex(lines, line => line.StartsWith("Public-Lines: ", StringComparison.Ordinal));
        var publicKey = $"{lines[0].Split(' ')[1]} {string.Concat(lines.Skip(start + 1).TakeWhile(line => !line.Contains(':', StringComparison.Ordinal)))}";

        await SignInAsync(path, publicKey, name.EndsWith("encrypted", StringComparison.Ordinal) ? Passphrase : "", cancellationToken);
    }

    [Test]
    public async Task AWrongPassphrase_IsAskedForAgain_AndIsInNothingThatTheEngineSays(CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("ed25519", cancellationToken, passphrase: Passphrase);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey);
        await using var engine = new EngineClient();
        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);
        await Assert.That((await engine.WaitForAsync(session, "awaitingPassphrase", cancellationToken)).GetProperty("again").GetBoolean()).IsFalse();

        foreach (var (wrong, times) in new[] { ("wrong", 2), ("", 3) })
        {
            await engine.CallAsync("session/answerPassphrase", new { sessionId = session, passphrase = wrong }, cancellationToken);
            await Assert.That((await engine.WaitForAsync(session, "awaitingPassphrase", cancellationToken, times)).GetProperty("again").GetBoolean()).IsTrue();
        }

        await engine.CallAsync("session/answerPassphrase", new { sessionId = session, passphrase = Passphrase }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
        await Assert.That(engine.ChangesOf(session)).DoesNotContain(Passphrase).And.DoesNotContain(path);
    }

    [Test]
    public async Task AfterADrop_TheKeySignsInAgain_WithoutAsking(CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("ed25519", cancellationToken, passphrase: Passphrase);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey);
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken, relay.Port);
        await engine.WaitForAsync(session, "awaitingPassphrase", cancellationToken);
        await engine.CallAsync("session/answerPassphrase", new { sessionId = session, passphrase = Passphrase }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);

        relay.Break();

        await engine.WaitForAsync(session, "connected", cancellationToken, times: 2);
        await Assert.That(engine.StatesOf(session).Count(state => state == "awaitingPassphrase")).IsEqualTo(1);
    }

    [Test]
    public async Task AKeyThatTheHostRefuses_IsSaid_AndThePasswordSignsIn(CancellationToken cancellationToken)
    {
        var (path, _) = await MakeKeyAsync("rsa", cancellationToken);
        await using var server = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        await Assert.That(await KeyResultAsync(engine, session, "awaitingPassword", cancellationToken)).IsEqualTo("refused");
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task AHostThatAlsoWantsAPassword_IsSaid_AndGetsBoth(CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("ed25519", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "AuthenticationMethods publickey,password");
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        await Assert.That(await KeyResultAsync(engine, session, "awaitingPassword", cancellationToken)).IsEqualTo("needsMore");
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task AHostThatWantsThePasswordFirst_GetsTheKeyAfterIt(CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("ed25519", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "AuthenticationMethods password,publickey");
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        await Assert.That(await KeyResultAsync(engine, session, "awaitingPassword", cancellationToken)).IsEqualTo("notWanted");
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);
        await engine.WaitForAsync(session, "connected", cancellationToken);
    }

    [Test]
    public async Task AHostThatAlsoWantsAnswers_IsSaid(CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("ed25519", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--questions", "yes", "--option", "AuthenticationMethods publickey,keyboard-interactive");
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        await Assert.That(await KeyResultAsync(engine, session, "awaitingAnswers", cancellationToken)).IsEqualTo("needsMore");
    }

    [Test]
    public async Task AHostThatTakesNoKeys_IsSaid_AndNoPassphraseIsAskedFor(CancellationToken cancellationToken)
    {
        var (path, _) = await MakeKeyAsync("ed25519", cancellationToken, passphrase: Passphrase);
        await using var server = await OpenSshServer.StartAsync("--option", "PubkeyAuthentication no");
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        await Assert.That(await KeyResultAsync(engine, session, "awaitingPassword", cancellationToken)).IsEqualTo("notWanted");
        await Assert.That(engine.StatesOf(session)).DoesNotContain("awaitingPassphrase");
    }

    [Test]
    [Arguments("PasswordAuthentication no")]
    [Arguments("MaxAuthTries 1")]
    public async Task ARefusedKey_WhenThereIsNothingElse_EndsTheSessionAndIsSaid(string option, CancellationToken cancellationToken)
    {
        var (path, _) = await MakeKeyAsync("ed25519", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--option", option);
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("signInFailed");
        await Assert.That(ended.GetProperty("keyResult").GetString()).IsEqualTo("refused");
    }

    [Test]
    [Arguments("missing", "fileNotFound")]
    [Arguments("folder", "fileNotReadable")]
    [Arguments("empty", "fileDamaged")]
    [Arguments("public", "fileDamaged")]
    [Arguments("cut", "fileDamaged")]
    [Arguments("large", "fileDamaged")]
    [Arguments("endless", "fileDamaged")]
    [Arguments("silent", "fileNotReadable")]
    [Arguments("relative", "fileNotFound")]
    [Arguments("dsa", "fileNotSupported")]
    public async Task AFileThatIsNoUse_IsSaid_AndThePasswordIsAskedFor(string kind, string expected, CancellationToken cancellationToken)
    {
        var path = await MakeBadFileAsync(kind, cancellationToken);
        await using var server = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient(stepLimit: TimeSpan.FromSeconds(3));

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);

        await Assert.That(await KeyResultAsync(engine, session, "awaitingPassword", cancellationToken)).IsEqualTo(expected);
        if (kind == "silent")
        {
            // Lets the engine's thread go, which waits for a writer.
            await File.WriteAllTextAsync(path, "", cancellationToken);
        }
    }

    [Test]
    [Arguments(false)]
    [Arguments(true)]
    public async Task AnRsaKey_ThatTheHostChecksWithSha1_SignsInOnlyWhenOlderAlgorithmsAreAllowed(bool isAllowed, CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("rsa", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "PubkeyAcceptedAlgorithms ssh-rsa");
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken, allowsOlderAlgorithms: isAllowed);

        if (isAllowed)
        {
            var connected = await engine.WaitForAsync(session, "connected", cancellationToken);
            await Assert.That(connected.GetProperty("protection").GetProperty("olderAlgorithms").EnumerateArray().Select(name => name.GetString() ?? "")).IsEquivalentTo(["ssh-rsa"]);
        }
        else
        {
            await Assert.That(await KeyResultAsync(engine, session, "awaitingPassword", cancellationToken)).IsEqualTo("refused");
        }
    }

    [Test]
    public async Task AnRsaKey_WhenTheHostTakesMore_IsNotCheckedWithSha1(CancellationToken cancellationToken)
    {
        var (path, publicKey) = await MakeKeyAsync("rsa", cancellationToken);
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "PubkeyAcceptedAlgorithms ssh-rsa,rsa-sha2-256");
        await using var engine = new EngineClient();

        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken, allowsOlderAlgorithms: true);

        var connected = await engine.WaitForAsync(session, "connected", cancellationToken);
        await Assert.That(connected.GetProperty("protection").GetProperty("olderAlgorithms").GetArrayLength()).IsEqualTo(0);
    }

    private static async Task<string?> KeyResultAsync(EngineClient engine, string session, string state, CancellationToken cancellationToken)
    {
        return (await engine.WaitForAsync(session, state, cancellationToken)).GetProperty("keyResult").GetString();
    }

    private static async Task SignInAsync(string path, string publicKey, string passphrase, CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync("--authorized-key", publicKey, "--option", "PasswordAuthentication no");
        await using var engine = new EngineClient();
        var session = await engine.OpenWithKeyAsync(server, path, cancellationToken);
        if (passphrase.Length > 0)
        {
            await engine.WaitForAsync(session, "awaitingPassphrase", cancellationToken);
            await engine.CallAsync("session/answerPassphrase", new { sessionId = session, passphrase }, cancellationToken);
        }

        await engine.WaitForAsync(session, "connected", cancellationToken);
        await engine.WriteAsync(session, "echo $((20 + 22))\n", cancellationToken);
        await engine.ReadUntilAsync(session, "42", cancellationToken);
    }

    /// <summary>Makes a key with ssh-keygen. Returns where it is, and the line for the host.</summary>
    private async Task<(string Path, string PublicKey)> MakeKeyAsync(string type, CancellationToken cancellationToken, string options = "", string passphrase = "")
    {
        var path = Path.Combine(_folder, $"id_{type}");
        await RunAsync("ssh-keygen", ["-q", "-t", type, .. options.Split(' ', StringSplitOptions.RemoveEmptyEntries), "-N", passphrase, "-f", path], cancellationToken);
        return (path, (await File.ReadAllTextAsync($"{path}.pub", cancellationToken)).Trim());
    }

    private async Task<string> MakeBadFileAsync(string kind, CancellationToken cancellationToken)
    {
        var path = Path.Combine(_folder, kind);
        switch (kind)
        {
            case "missing":
                break;
            case "relative":
                return "id_ed25519";
            case "endless":
                return "/dev/zero";
            case "folder":
                Directory.CreateDirectory(path);
                break;
            case "empty":
                await File.WriteAllTextAsync(path, "", cancellationToken);
                break;
            case "public":
                return $"{(await MakeKeyAsync("ed25519", cancellationToken)).Path}.pub";
            case "cut":
                // All the lines of a key file, but not all of the key.
                var lines = await File.ReadAllLinesAsync((await MakeKeyAsync("ed25519", cancellationToken)).Path, cancellationToken);
                await File.WriteAllLinesAsync(path, [.. lines[..2], lines[^1]], cancellationToken);
                break;
            case "large":
                var key = await File.ReadAllTextAsync((await MakeKeyAsync("ed25519", cancellationToken)).Path, cancellationToken);
                await File.WriteAllTextAsync(path, key + new string('\n', 64 * 1024), cancellationToken);
                break;
            case "silent":
                await RunAsync("mkfifo", [path], cancellationToken);
                break;
            case "dsa":
                await RunAsync("openssl", ["dsaparam", "-genkey", "-noout", "-out", path, "1024"], cancellationToken);
                break;
            default:
                throw new ArgumentOutOfRangeException(nameof(kind), kind, "Unknown kind of file.");
        }

        return path;
    }

    private static async Task RunAsync(string program, string[] arguments, CancellationToken cancellationToken)
    {
        using var process = Process.Start(new ProcessStartInfo(program, arguments) { RedirectStandardError = true }) ?? throw new InvalidOperationException($"{program} did not start.");
        var error = await process.StandardError.ReadToEndAsync(cancellationToken);
        await process.WaitForExitAsync(cancellationToken);
        if (process.ExitCode != 0)
        {
            throw new InvalidOperationException($"{program} failed: {error}");
        }
    }
}
