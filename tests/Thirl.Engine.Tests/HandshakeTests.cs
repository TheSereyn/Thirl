using StreamJsonRpc;
using Thirl.Contracts;

namespace Thirl.Engine.Tests;

public sealed class HandshakeTests
{
    [Test]
    public async Task Hello_WithTheSameProtocolVersion_ReturnsTheEngineVersion(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var answer = await engine.CallAsync("engine/hello", new { protocolVersion = Protocol.Version }, cancellationToken);

        await Assert.That(answer.GetProperty("protocolVersion").GetInt32()).IsEqualTo(Protocol.Version);
        await Assert.That(answer.GetProperty("engineVersion").GetString()).IsNotEmpty();
    }

    [Test]
    [Arguments(0)]
    [Arguments(Protocol.Version + 1)]
    public async Task Hello_WithAnotherProtocolVersion_IsRefusedWithItsOwnCode(int version, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        var error = await Assert.That(() => engine.CallAsync("engine/hello", new { protocolVersion = version }, cancellationToken))
            .Throws<RemoteInvocationException>();

        await Assert.That(error?.ErrorCode).IsEqualTo(1001);
    }

    [Test]
    public async Task Hello_WithoutAVersion_IsRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient();

        await Assert.That(() => engine.CallAsync("engine/hello", new { }, cancellationToken)).Throws<RemoteRpcException>();
    }
}
