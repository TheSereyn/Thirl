using System.Diagnostics.CodeAnalysis;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Nerdbank.Streams;
using StreamJsonRpc;
using Thirl.Ssh;
using Thirl.Vault;

namespace Thirl.Engine.Tests;

/// <summary>Talks to an engine inside the test process, over a real message connection.</summary>
internal sealed class EngineClient : IAsyncDisposable
{
    private readonly EngineConnection _engine;
    private readonly JsonRpc _client;
    private readonly string _dataFolder;
    private readonly bool _ownsDataFolder;
    private readonly List<JsonElement> _changes = [];
    private readonly List<(string Session, JsonElement Progress)> _pastes = [];
    private TaskCompletionSource _changed = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <param name="dataFolder">The folder for what Thirl remembers. Without one, the client has a new one of its own.</param>
    /// <param name="stepLimit">The time for each step of connecting, when the usual one is too long for a test.</param>
    /// <param name="heartBeat">How long a session is quiet before the host is asked if it is still there, likewise.</param>
    /// <param name="agentSocket">Where the SSH agent listens. Without one there is none, whatever the computer has.</param>
    public EngineClient(string? dataFolder = null, TimeSpan? stepLimit = null, TimeSpan? heartBeat = null, string? agentSocket = null)
    {
        _ownsDataFolder = dataFolder is null;
        _dataFolder = dataFolder ?? Directory.CreateTempSubdirectory("thirl-").FullName;
        var (engineSide, clientSide) = FullDuplexStream.CreatePair();
        _engine = EngineConnection.Open(engineSide, engineSide, _dataFolder, stepLimit, heartBeat, KeySettings.Least, new SshAgents(agentSocket));
        _client = CreateClient(clientSide);
        _client.AddLocalRpcMethod("session/changed", OnSessionChanged);
        _client.AddLocalRpcMethod("session/pasteChanged", OnPasteChanged);
        _client.StartListening();
    }

    public Task<JsonElement> CallAsync(string method, object? request, CancellationToken cancellationToken)
    {
        return _client.InvokeWithParameterObjectAsync<JsonElement>(method, request, cancellationToken);
    }

    /// <summary>Asks for a session, and returns its id.</summary>
    public async Task<string> OpenAsync(string address, CancellationToken cancellationToken, int columns = 80, int rows = 24, string kind = "ssh", bool allowsOlderAlgorithms = false, string? keyFile = null, object? agent = null)
    {
        var answer = await CallAsync("session/open", new { kind, address, columns, rows, allowsOlderAlgorithms, keyFile, agent }, cancellationToken);
        return answer.GetProperty("sessionId").GetString() ?? "";
    }

    /// <summary>Signs in to a server, whatever its key is, and returns the id of the session.</summary>
    public async Task<string> ConnectAsync(OpenSshServer server, CancellationToken cancellationToken, int columns = 80, int rows = 24, int? port = null, bool allowsOlderAlgorithms = false)
    {
        var sessionId = await OpenToPasswordAsync(server, cancellationToken, columns, rows, port, allowsOlderAlgorithms);
        await CallAsync("session/answerPassword", new { sessionId, password = server.Password }, cancellationToken);
        await WaitForAsync(sessionId, "connected", cancellationToken);
        return sessionId;
    }

    /// <summary>Opens a session that signs in with a key file, to a server whose own key does not matter.</summary>
    public async Task<string> OpenWithKeyAsync(OpenSshServer server, string keyFile, CancellationToken cancellationToken, int? port = null, bool allowsOlderAlgorithms = false)
    {
        var sessionId = await OpenAsync($"{server.User}@127.0.0.1:{port ?? server.Port}", cancellationToken, allowsOlderAlgorithms: allowsOlderAlgorithms, keyFile: keyFile);
        await WaitForAsync(sessionId, "awaitingHostKey", cancellationToken);
        await CallAsync("session/answerHostKey", new { sessionId, answer = "once" }, cancellationToken);
        return sessionId;
    }

    /// <summary>Opens a session that signs in with the SSH agent, likewise.</summary>
    /// <param name="key">The fingerprint of the one key to use, or null for all of them.</param>
    public async Task<string> OpenWithAgentAsync(OpenSshServer server, CancellationToken cancellationToken, string? key = null, int? port = null, bool allowsOlderAlgorithms = false)
    {
        var sessionId = await OpenAsync($"{server.User}@127.0.0.1:{port ?? server.Port}", cancellationToken, allowsOlderAlgorithms: allowsOlderAlgorithms, agent: new { key });
        await WaitForAsync(sessionId, "awaitingHostKey", cancellationToken);
        await CallAsync("session/answerHostKey", new { sessionId, answer = "once" }, cancellationToken);
        return sessionId;
    }

    /// <summary>Connects to a server, whatever its key is, until it asks for the password.</summary>
    public async Task<string> OpenToPasswordAsync(OpenSshServer server, CancellationToken cancellationToken, int columns = 80, int rows = 24, int? port = null, bool allowsOlderAlgorithms = false)
    {
        var sessionId = await OpenAsync($"{server.User}@127.0.0.1:{port ?? server.Port}", cancellationToken, columns, rows, allowsOlderAlgorithms: allowsOlderAlgorithms);
        await WaitForAsync(sessionId, "awaitingHostKey", cancellationToken);
        await CallAsync("session/answerHostKey", new { sessionId, answer = "once" }, cancellationToken);
        await WaitForAsync(sessionId, "awaitingPassword", cancellationToken);
        return sessionId;
    }

    /// <summary>Waits until the session is or has been in a state, a number of times, and returns the last change that announced it.</summary>
    public async Task<JsonElement> WaitForAsync(string sessionId, string state, CancellationToken cancellationToken, int times = 1)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(TimeSpan.FromSeconds(20));
        while (true)
        {
            Task changed;
            lock (_changes)
            {
                changed = _changed.Task;
                var ofSession = _changes.Where(change => change.GetProperty("sessionId").GetString() == sessionId).ToList();
                var found = ofSession.Where(change => change.GetProperty("state").GetString() == state).ToList();
                if (found.Count >= times)
                {
                    return found[^1];
                }

                if (ofSession.LastOrDefault() is { ValueKind: JsonValueKind.Object } last && last.GetProperty("state").GetString() == "ended")
                {
                    throw new InvalidOperationException($"The session ended before it was {state}: {last}");
                }
            }

            await changed.WaitAsync(limit.Token);
        }
    }

    /// <summary>All that the engine said about a session, as text.</summary>
    public string ChangesOf(string sessionId)
    {
        lock (_changes)
        {
            return string.Join('\n', _changes.Where(change => change.GetProperty("sessionId").GetString() == sessionId).Select(change => change.GetRawText()));
        }
    }

    /// <summary>Every state that a session has been in, in order.</summary>
    public IReadOnlyList<string?> StatesOf(string sessionId)
    {
        lock (_changes)
        {
            return [.. _changes.Where(change => change.GetProperty("sessionId").GetString() == sessionId).Select(change => change.GetProperty("state").GetString())];
        }
    }

    /// <summary>Everything the engine told about pastes into a session, in order. Null is the end of one.</summary>
    public IReadOnlyList<JsonElement> PastesOf(string sessionId)
    {
        lock (_changes)
        {
            return [.. _pastes.Where(paste => paste.Session == sessionId).Select(paste => paste.Progress)];
        }
    }

    /// <summary>Waits until the engine told something about a paste into a session.</summary>
    public async Task WaitForPasteAsync(string sessionId, Predicate<JsonElement> isWanted, CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(TimeSpan.FromSeconds(20));
        while (true)
        {
            Task changed;
            lock (_changes)
            {
                changed = _changed.Task;
            }

            if (PastesOf(sessionId).Any(paste => isWanted(paste)))
            {
                return;
            }

            await changed.WaitAsync(limit.Token);
        }
    }

    /// <summary>Makes a call that the engine must refuse, and returns the code of the refusal.</summary>
    public async Task<int> RefusalAsync(string method, object request, CancellationToken cancellationToken)
    {
        var error = await Assert.That(() => CallAsync(method, request, cancellationToken)).Throws<RemoteRpcException>();
        return (int)(error?.ErrorCode ?? 0);
    }

    public async Task WriteAsync(string sessionId, string text, CancellationToken cancellationToken)
    {
        await CallAsync("session/write", new { sessionId, data = Encoding.UTF8.GetBytes(text) }, cancellationToken);
    }

    /// <summary>Reads until the output holds a text, and returns everything it read.</summary>
    public async Task<string> ReadUntilAsync(string sessionId, string expected, CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(TimeSpan.FromSeconds(20));
        var wanted = Encoding.UTF8.GetBytes(expected);
        var output = new List<byte>();
        while (true)
        {
            var batch = await CallAsync("session/readOutput", new { sessionId }, limit.Token);
            // Only where it can be new, because the output can be long.
            var start = Math.Max(0, output.Count - wanted.Length);
            output.AddRange(batch.GetProperty("data").GetBytesFromBase64());
            if (CollectionsMarshal.AsSpan(output)[start..].IndexOf(wanted) >= 0)
            {
                return Encoding.UTF8.GetString([.. output]);
            }

            if (batch.GetProperty("completed").GetBoolean())
            {
                throw new InvalidOperationException($"The output ended without '{expected}': {Encoding.UTF8.GetString([.. output])}");
            }
        }
    }

    /// <summary>Reads what the current shell still had to say, to its end.</summary>
    public async Task ReadToEndAsync(string sessionId, CancellationToken cancellationToken)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        limit.CancelAfter(TimeSpan.FromSeconds(20));
        JsonElement batch;
        do
        {
            batch = await CallAsync("session/readOutput", new { sessionId }, limit.Token);
        }
        while (!batch.GetProperty("completed").GetBoolean());
    }

    public async ValueTask DisposeAsync()
    {
        _client.Dispose();
        await _engine.DisposeAsync();
        if (_ownsDataFolder)
        {
            Directory.Delete(_dataFolder, recursive: true);
        }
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

    private void OnPasteChanged(string sessionId, JsonElement? progress)
    {
        lock (_changes)
        {
            _pastes.Add((sessionId, JsonSerializer.SerializeToElement(progress)));
            _changed.TrySetResult();
            _changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
        }
    }

    private void OnSessionChanged(string sessionId, string state, JsonElement? hostKey, JsonElement? trustedKeys, JsonElement? protection, bool? canBreak, JsonElement? controlLines, string? reason, JsonElement? signInMethods, JsonElement? portGroup, JsonElement? olderAlgorithms, string? keyResult, bool? again, string? savedPassword, JsonElement? refusedPassword, bool? canSavePassword, JsonElement? passwordQuestion, string? instruction, JsonElement? questions, int? attempt, int? delayMilliseconds)
    {
        lock (_changes)
        {
            _changes.Add(JsonSerializer.SerializeToElement(new { sessionId, state, hostKey, trustedKeys, protection, canBreak, controlLines, reason, signInMethods, portGroup, olderAlgorithms, keyResult, again, savedPassword, refusedPassword, canSavePassword, passwordQuestion, instruction, questions, attempt, delayMilliseconds }));
            _changed.TrySetResult();
            _changed = new(TaskCreationOptions.RunContinuationsAsynchronously);
        }
    }
}
