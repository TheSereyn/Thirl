using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using StreamJsonRpc;

namespace Thirl.Engine;

/// <summary>The message connection between the engine and the interface.</summary>
internal static class EngineConnection
{
    private static readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web)
    {
        // Reject a message with a missing or null value, instead of filling in a default.
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
    };

    [SuppressMessage("Reliability", "CA2000", Justification = "JsonRpc disposes the handler and its formatter.")]
    public static JsonRpc Create(Stream output, Stream input, EngineApi api)
    {
        var formatter = new SystemTextJsonFormatter { JsonSerializerOptions = _json };
        return new JsonRpc(new HeaderDelimitedMessageHandler(output, input, formatter), api);
    }
}
