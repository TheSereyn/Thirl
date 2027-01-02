using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Threading.Channels;
using StreamJsonRpc;
using Thirl.Contracts;
using Thirl.Serial;
using Thirl.Sessions;
using Thirl.Ssh;
using Thirl.Telnet;
using Thirl.Vault;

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

    /// <summary>A host that has gone is noticed after two to three times this.</summary>
    private static readonly TimeSpan _defaultHeartBeat = TimeSpan.FromSeconds(15);

    /// <summary>Changes wait here for their turn, so that they are sent in the order they happened.</summary>
    private readonly Channel<(string Method, object Change)> _changes = Channel.CreateUnbounded<(string Method, object Change)>();
    private readonly SessionList _sessions;
    private readonly SettingsFile _settings;
    private readonly HostListFile _hosts;
    private readonly VaultFile _vaultFile;
    private readonly PasswordVault _vault;
    private readonly JsonRpc _rpc;
    private readonly Task _sending;

    private EngineConnection(Stream output, Stream input, string dataFolder, TimeSpan stepLimit, TimeSpan heartBeat, KeySettings vaultKeys, SshAgents agents)
    {
        var trustedHosts = new TrustedHosts(new TrustedHostsFile(dataFolder));
        _settings = new SettingsFile(dataFolder);
        _hosts = new HostListFile(dataFolder);
        var guard = new KeyGuard();
        var passwords = new PasswordKeeping(guard, IsKeepingWantedAsync);
        _vaultFile = new VaultFile(dataFolder);
        _vault = new PasswordVault(_vaultFile, guard, () => _changes.Writer.TryWrite(("vault/changed", new VaultChanged())), vaultKeys);
        var transports = new Transports(new SshTransport(stepLimit, heartBeat, agents), new TelnetTransport(stepLimit, heartBeat), new SerialTransport());
        _sessions = new SessionList(
            transports,
            trustedHosts,
            (session, status) => _changes.Writer.TryWrite(("session/changed", Messages.ToChange(session.Id, status))),
            (session, progress) => _changes.Writer.TryWrite(("session/pasteChanged", Messages.ToChange(session.Id, progress))),
            TimeProvider.System,
            passwords,
            _vault);
        _rpc = Create(output, input, new EngineApi(_sessions, _settings, _hosts, _vault, agents));
        _rpc.StartListening();
        _sending = SendChangesAsync();
    }

    /// <summary>Completes when the interface closes its end.</summary>
    public Task Completion => _rpc.Completion;

    /// <param name="output">Where messages to the interface go.</param>
    /// <param name="input">Where messages from the interface come from.</param>
    /// <param name="dataFolder">The folder for what Thirl remembers.</param>
    /// <param name="stepLimit">The time for each step of connecting.</param>
    /// <param name="heartBeat">How long a session is quiet before the host is asked if it is still there.</param>
    /// <param name="vaultKeys">How much work it is to try a master password for a new vault.</param>
    /// <param name="agents">The SSH agents to sign in with.</param>
    public static EngineConnection Open(Stream output, Stream input, string dataFolder, TimeSpan? stepLimit = null, TimeSpan? heartBeat = null, KeySettings? vaultKeys = null, SshAgents? agents = null)
    {
        return new EngineConnection(output, input, dataFolder, stepLimit ?? _defaultStepLimit, heartBeat ?? _defaultHeartBeat, vaultKeys ?? KeySettings.Usual, agents ?? SshAgents.OfThisComputer());
    }

    public async ValueTask DisposeAsync()
    {
        await _sessions.DisposeAsync();
        _changes.Writer.TryComplete();
        await _sending;
        await _settings.DisposeAsync();
        await _hosts.DisposeAsync();
        await _vaultFile.DisposeAsync();
        _vault.Dispose();
        _rpc.Dispose();
    }

    /// <summary>Not when the settings cannot be read, because the user can have switched it off.</summary>
    private async Task<bool> IsKeepingWantedAsync(CancellationToken cancellationToken)
    {
        var stored = await _settings.ReadAsync(cancellationToken);
        return stored.Settings.KeepPasswords && !stored.IsUnreadable;
    }

    [SuppressMessage("Reliability", "CA2000", Justification = "JsonRpc disposes the handler and its formatter.")]
    private static JsonRpc Create(Stream output, Stream input, EngineApi api)
    {
        var formatter = new SystemTextJsonFormatter { JsonSerializerOptions = _json };
        return new JsonRpc(new HeaderDelimitedMessageHandler(output, input, formatter), api);
    }

    private async Task SendChangesAsync()
    {
        await foreach (var (method, change) in _changes.Reader.ReadAllAsync())
        {
            try
            {
                await _rpc.NotifyWithParameterObjectAsync(method, change);
            }
            catch (Exception error) when (error is ConnectionLostException or ObjectDisposedException)
            {
                // The interface has gone, and the engine is about to stop.
            }
        }
    }
}
