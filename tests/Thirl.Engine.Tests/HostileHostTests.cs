using System.Net;
using System.Net.Sockets;

namespace Thirl.Engine.Tests;

public sealed class HostileHostTests
{
    [Test]
    [Arguments("")]
    [Arguments("SSH-2.0-x\r\n")]
    [Arguments("SSH-2.0-x\r\n\0\0\0\u000c\u000a\u0014 is not a key exchange")]
    [Arguments("SSH-2.0-x\r\n\u007f\u007f\u007f\u007f\u007f\u007f\u007f\u007f\u007f")]
    [Arguments("HTTP/1.1 400 Bad Request\r\n\r\n")]
    public async Task Open_WhenTheHostDoesNotSpeakSsh_EndsTheSession(string answer, CancellationToken cancellationToken)
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        await using var engine = new EngineClient();

        var session = await engine.OpenAsync($"deploy@127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}", cancellationToken);
        await AnswerAsync(listener, answer, cancellationToken);

        var ended = await engine.WaitForAsync(session, "ended", cancellationToken);
        await Assert.That(ended.GetProperty("reason").GetString()).IsEqualTo("failed");
        await engine.CallAsync("session/close", new { sessionId = session }, cancellationToken);
    }

    private static async Task AnswerAsync(TcpListener listener, string answer, CancellationToken cancellationToken)
    {
        using var connection = await listener.AcceptTcpClientAsync(cancellationToken);
        await connection.GetStream().WriteAsync(answer.Select(character => (byte)character).ToArray(), cancellationToken);
    }
}
