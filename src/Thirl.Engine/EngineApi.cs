using StreamJsonRpc;
using Thirl.Contracts;

namespace Thirl.Engine;

/// <summary>The calls that the engine answers.</summary>
internal sealed class EngineApi
{
    [JsonRpcMethod("engine/hello", UseSingleObjectParameterDeserialization = true)]
    public static HelloResponse Hello(HelloRequest request)
    {
        if (request.ProtocolVersion != Protocol.Version)
        {
            throw new LocalRpcException($"Expected protocol version {Protocol.Version}.")
            {
                ErrorCode = ErrorCodes.VersionMismatch,
            };
        }

        var version = typeof(EngineApi).Assembly.GetName().Version?.ToString() ?? "unknown";
        return new HelloResponse(Protocol.Version, version);
    }
}
