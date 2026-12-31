using System.Text.Json;

namespace Thirl.Engine.Tests;

/// <summary>A data folder with a vault, across starts of the engine.</summary>
public abstract class VaultScenario
{
    protected const string Master = "correct horse battery";

    protected string DataFolder { get; } = Directory.CreateTempSubdirectory("thirl-").FullName;

    protected string VaultPath => Path.Combine(DataFolder, "vault");

    protected string HostsPath => Path.Combine(DataFolder, "hosts.json");

    [After(Test)]
    public void DeleteDataFolder()
    {
        Directory.Delete(DataFolder, recursive: true);
    }

    protected static object Host(string address, string newPassword)
    {
        return new { name = "", kind = "ssh", address, notes = "", newPassword };
    }

    protected static string IdOf(JsonElement host)
    {
        return host.GetProperty("id").GetString()!;
    }

    protected static string PasswordIdOf(JsonElement host)
    {
        return host.GetProperty("passwordId").GetString()!;
    }

    private protected static async Task<string?> StateAsync(EngineClient engine, CancellationToken cancellationToken)
    {
        return (await engine.CallAsync("vault/read", null, cancellationToken)).GetProperty("state").GetString();
    }

    /// <summary>Makes a vault, and a host with a password in it. Returns the id of the password.</summary>
    private protected async Task<string> SaveAsync(string address, string password, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(DataFolder);
        await engine.CallAsync("vault/create", new { masterPassword = Master }, cancellationToken);
        var list = await engine.CallAsync("hosts/add", Host(address, password), cancellationToken);
        return PasswordIdOf(list.GetProperty("hosts")[0]);
    }

    private protected static async Task<JsonElement> PasswordsAsync(EngineClient engine, CancellationToken cancellationToken)
    {
        return (await engine.CallAsync("vault/listPasswords", null, cancellationToken)).GetProperty("passwords");
    }

    private protected async Task<EngineClient> UnlockedAsync(CancellationToken cancellationToken)
    {
        var engine = new EngineClient(DataFolder);
        await engine.CallAsync("vault/unlock", new { masterPassword = Master }, cancellationToken);
        return engine;
    }

    /// <summary>Connects with a saved password, and accepts the key of the host.</summary>
    private protected static async Task<string> OpenAsync(EngineClient engine, string address, string passwordId, CancellationToken cancellationToken)
    {
        var answer = await engine.CallAsync("session/open", new { kind = "ssh", address, columns = 80, rows = 24, passwordId }, cancellationToken);
        var sessionId = answer.GetProperty("sessionId").GetString()!;
        await engine.WaitForAsync(sessionId, "awaitingHostKey", cancellationToken);
        await engine.CallAsync("session/answerHostKey", new { sessionId, answer = "once" }, cancellationToken);
        return sessionId;
    }
}
