namespace Thirl.Engine.Tests;

[RequiresOpenSshServer]
[ClassDataSource<OpenSshServer>(Shared = SharedType.PerTestSession)]
public sealed class ConnectTests(OpenSshServer server)
{
    [Test]
    public async Task Open_WithTheRightPassword_GivesAWorkingShell(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var session = await engine.ConnectAsync(server, cancellationToken);
        await engine.WriteAsync(session, "echo $((6 * 7))-$USER\r", cancellationToken);

        await engine.ReadUntilAsync(session, $"42-{server.User}\r\n", cancellationToken);
    }
}
