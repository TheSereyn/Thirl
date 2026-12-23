using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using StreamJsonRpc;
using Thirl.Contracts;
using Thirl.Sessions;
using Thirl.Ssh;

namespace Thirl.Engine;

/// <summary>The message connection to the interface, and the sessions that live as long as it does.</summary>
internal sealed class EngineConnection : IAsyncDisposable
{
    private static readonly JsonSerializerOptions _json = new(JsonSerializerDefaults.Web)
    {
        // Reject a message with a missing or null value, instead of filling in a default.
        RespectNullableAnnotations = true,
        RespectRequiredConstructorParameters = true,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase, allowIntegerValues: false) },
    };

    /// <summary>Longer than a slow link needs, and short enough to wait for.</summary>
    private static readonly TimeSpan _defaultStepLimit = TimeSpan.FromSeconds(20);

    /// <summary>Changes wait here for their turn, so that they are sent in the order they happened.</summary>
    private readonly Channel<SessionChanged> _changes = Channel.CreateUnbounded<SessionChanged>();
    private readonly SessionList _sessions;
    private readonly JsonRpc _rpc;
    private readonly Task _sending;

    private EngineConnection(Stream output, Stream input, string dataFolder, TimeSpan stepLimit)
    {
        var trustedHosts = new TrustedHosts(new TrustedHostsFile(dataFolder));
        _sessions = new SessionList(new SshTransport(stepLimit), trustedHosts, (session, status) => _changes.Writer.TryWrite(Messages.ToChange(session.Id, status)));
        _rpc = Create(output, input, new EngineApi(_sessions));
        _rpc.StartListening();
        _sending = SendChangesAsync();
    }

    /// <summary>Completes when the interface closes its end.</summary>
    public Task Completion => _rpc.Completion;

    /// <param name="output">Where messages to the interface go.</param>
    /// <param name="input">Where messages from the interface come from.</param>
    /// <param name="dataFolder">The folder for what Thirl remembers.</param>
    /// <param name="stepLimit">The time for each step of connecting.</param>
    public static EngineConnection Open(Stream output, Stream input, string dataFolder, TimeSpan? stepLimit = null)
    {
        return new EngineConnection(output, input, dataFolder, stepLimit ?? _defaultStepLimit);
    }

    public async ValueTask DisposeAsync()
    {
        await _sessions.DisposeAsync();
        _changes.Writer.TryComplete();
        await _sending;
        _rpc.Dispose();
    }

    [SuppressMessage("Reliability", "CA2000", Justification = "JsonRpc disposes the handler and its formatter.")]
    private static JsonRpc Create(Stream output, Stream input, EngineApi api)
    {
        var formatter = new SystemTextJsonFormatter { JsonSerializerOptions = _json };
        return new JsonRpc(new HeaderDelimitedMessageHandler(output, input, formatter), api);
    }

    private async Task SendChangesAsync()
    {
        await foreach (var change in _changes.Reader.ReadAllAsync())
        {
            try
            {
                await _rpc.NotifyWithParameterObjectAsync("session/changed", change);
            }
            catch (Exception error) when (error is ConnectionLostException or ObjectDisposedException)
            {
                // The interface has gone, and the engine is about to stop.
            }
        }
    }
}
