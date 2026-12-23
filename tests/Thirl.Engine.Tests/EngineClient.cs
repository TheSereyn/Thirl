using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using Nerdbank.Streams;
using StreamJsonRpc;

namespace Thirl.Engine.Tests;

/// <summary>Talks to an engine inside the test process, over a real message connection.</summary>
internal sealed class EngineClient : IDisposable
{
    private readonly JsonRpc _engine;
    private readonly JsonRpc _client;

    public EngineClient()
    {
        var (engineSide, clientSide) = FullDuplexStream.CreatePair();
        _engine = EngineConnection.Create(engineSide, engineSide, new EngineApi());
        _engine.StartListening();

        _client = CreateClient(clientSide);
        _client.StartListening();
    }

    public Task<JsonElement> CallAsync(string method, object? request, CancellationToken cancellationToken)
    {
        return _client.InvokeWithParameterObjectAsync<JsonElement>(method, request, cancellationToken);
    }

    [SuppressMessage("Reliability", "CA2000", Justification = "JsonRpc disposes the handler and its formatter.")]
    private static JsonRpc CreateClient(Stream stream)
    {
        var formatter = new SystemTextJsonFormatter
        {
            JsonSerializerOptions = new JsonSerializerOptions(JsonSerializerDefaults.Web),
        };
        return new JsonRpc(new HeaderDelimitedMessageHandler(stream, stream, formatter));
    }

    public void Dispose()
    {
        _client.Dispose();
        _engine.Dispose();
    }
}
