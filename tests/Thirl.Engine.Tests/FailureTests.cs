using System.Net;
using System.Net.Sockets;

namespace Thirl.Engine.Tests;

/// <summary>Every way in which a connection can fail has a reason of its own.</summary>
public sealed class FailureTests
{
    private static readonly TimeSpan _shortLimit = TimeSpan.FromSeconds(2);

    [Test]
    public async Task Open_WithANameThatDoesNotExist_SaysSo(CancellationToken cancellationToken)
    {
        // RFC 2606 keeps .invalid free, so that it never exists.
        await Assert.That(await ReasonAsync("deploy@no-such-host.invalid", cancellationToken)).IsEqualTo("nameNotFound");
    }

    [Test]
    public async Task Open_WhenNothingListens_SaysRefused(CancellationToken cancellationToken)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = PortOf(listener);
        listener.Stop();

        // Windows tries a refused connection again for two seconds, so this needs more time than the others.
        await Assert.That(await ReasonAsync($"deploy@127.0.0.1:{port}", cancellationToken, TimeSpan.FromSeconds(10))).IsEqualTo("refused");
    }

    [Test]
    public async Task Open_WhenNoComputerHasTheAddress_SaysNoAnswer(CancellationToken cancellationToken)
    {
        // RFC 5737 keeps this address free for examples.
        await Assert.That(await ReasonAsync("deploy@192.0.2.1", cancellationToken)).IsEqualTo("noAnswer");
    }

    [Test]
    public async Task Open_ALinkLocalAddressWithoutItsInterface_SaysNoAnswer(CancellationToken cancellationToken)
    {
        await Assert.That(await ReasonAsync("deploy@fe80::1", cancellationToken)).IsEqualTo("noAnswer");
    }

    [Test]
    public async Task Open_WhenTheHostConnectsButSaysNothing_StopsInTime(CancellationToken cancellationToken)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();

        await Assert.That(await ReasonAsync($"deploy@127.0.0.1:{PortOf(listener)}", cancellationToken)).IsEqualTo("noAnswer");
    }

    [Test]
    public async Task Open_WhenTheHostStopsDuringTheKeyExchange_StopsInTime(CancellationToken cancellationToken)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var reason = ReasonAsync($"deploy@127.0.0.1:{PortOf(listener)}", cancellationToken);
        using var connection = await listener.AcceptTcpClientAsync(cancellationToken);
        await connection.GetStream().WriteAsync("SSH-2.0-Test\r\n"u8.ToArray(), cancellationToken);

        await Assert.That(await reason).IsEqualTo("noAnswer");
    }

    [Test]
    [RequiresOpenSshServer]
    [Arguments("KexAlgorithms diffie-hellman-group14-sha1")]
    [Arguments("Ciphers aes128-cbc")]
    [Arguments("HostKeyAlgorithms ssh-rsa")]
    [Arguments("MACs hmac-sha1")]
    public async Task Open_WhenTheHostOffersOnlyLegacyAlgorithms_SaysSo(string option, CancellationToken cancellationToken)
    {
        // The usual ciphers need no MAC, so a host with a legacy MAC alone also needs an older cipher.
        await using var legacy = await OpenSshServer.StartAsync("--option", option, "--option", option.StartsWith("Ciphers", StringComparison.Ordinal) ? "MACs hmac-sha1" : "Ciphers aes256-ctr", "--host-key", "rsa");

        await Assert.That(await ReasonAsync(legacy.Address, cancellationToken)).IsEqualTo("noSharedAlgorithm");
        await legacy.DisposeAsync();
        await Assert.That(legacy.Log).DoesNotContain("userauth-request");
    }

    [Test]
    [RequiresOpenSshServer]
    public async Task Password_WhenTheHostStopsWaitingForIt_SaysThatTheHostClosedTheConnection(CancellationToken cancellationToken)
    {
        await using var impatient = await OpenSshServer.StartAsync("--option", "LoginGraceTime 2");
        await using var engine = new EngineClient();

        var session = await engine.OpenToPasswordAsync(impatient, cancellationToken);

        await Assert.That(await EndOfAsync(engine, session, cancellationToken)).IsEqualTo("closedByHost");
    }

    [Test]
    [RequiresOpenSshServer]
    public async Task Password_WhenItIsWrongAndTheHostHangsUp_SaysThatSigningInFailed(CancellationToken cancellationToken)
    {
        await using var strict = await OpenSshServer.StartAsync("--option", "MaxAuthTries 1");
        await using var engine = new EngineClient();
        var session = await engine.OpenToPasswordAsync(strict, cancellationToken);

        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = "wrong" }, cancellationToken);

        await Assert.That(await EndOfAsync(engine, session, cancellationToken)).IsEqualTo("signInFailed");
    }

    [Test]
    [RequiresOpenSshServer]
    public async Task Open_OverIpv6_Connects(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync();
        await using var engine = new EngineClient();

        var session = await engine.OpenAsync($"{server.User}@[::1]:{server.Port}", cancellationToken);

        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
    }

    [Test]
    public async Task Close_WhileTheHostDoesNotAnswer_EndsAtOnce(CancellationToken cancellationToken)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        await using var engine = new EngineClient();
        var session = await engine.OpenAsync($"deploy@127.0.0.1:{PortOf(listener)}", cancellationToken);
        using var connection = await listener.AcceptTcpClientAsync(cancellationToken);

        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken).WaitAsync(TimeSpan.FromSeconds(2), cancellationToken);

        // The other side sees the connection close: it reads the greeting of the engine and then the end.
        using var reader = new StreamReader(connection.GetStream());
        await reader.ReadToEndAsync(cancellationToken).WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
    }

    [Test]
    [RequiresOpenSshServer]
    public async Task Close_WhileTheHostChecksThePassword_HangsUpAtOnce(CancellationToken cancellationToken)
    {
        await using var server = await OpenSshServer.StartAsync();
        await using var relay = new Relay(server.Port);
        await using var engine = new EngineClient();
        var session = await engine.OpenAsync($"{server.User}@127.0.0.1:{relay.Port}", cancellationToken);
        await engine.WaitForAsync(session, "awaitingHostKey", cancellationToken);
        await engine.CallAsync("session/answerHostKey", new { sessionId = session, answer = "once" }, cancellationToken);
        await engine.WaitForAsync(session, "awaitingPassword", cancellationToken);
        relay.FallSilent();
        await engine.CallAsync("session/answerPassword", new { sessionId = session, password = server.Password }, cancellationToken);

        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken);

        await relay.Closed.WaitAsync(TimeSpan.FromSeconds(5), cancellationToken);
    }

    private static int PortOf(TcpListener listener)
    {
        return ((IPEndPoint)listener.LocalEndpoint).Port;
    }

    private static async Task<string?> ReasonAsync(string address, CancellationToken cancellationToken, TimeSpan? stepLimit = null)
    {
        await using var engine = new EngineClient(stepLimit: stepLimit ?? _shortLimit);
        var session = await engine.OpenAsync(address, cancellationToken);
        return await EndOfAsync(engine, session, cancellationToken);
    }

    private static async Task<string?> EndOfAsync(EngineClient engine, string session, CancellationToken cancellationToken)
    {
        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        return ended.GetProperty("reason").GetString();
    }
}
