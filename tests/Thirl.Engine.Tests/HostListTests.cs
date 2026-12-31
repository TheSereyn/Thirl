using System.Text.Json;
using Thirl.Contracts;
using TUnit.Assertions.Enums;

namespace Thirl.Engine.Tests;

/// <summary>The hosts that the user saved, across two starts of the engine.</summary>
public sealed class HostListTests : IDisposable
{
    private const int InvalidParams = -32602;

    private static readonly object _line = new { baudRate = 115200, dataBits = 8, parity = "none", stopBits = 1, flowControl = "xonXoff", dtr = true, rts = false, pasteWaitMilliseconds = 100 };

    private readonly string _dataFolder = Directory.CreateTempSubdirectory("thirl-").FullName;

    private string HostsFile => Path.Combine(_dataFolder, "hosts.json");

    public void Dispose()
    {
        Directory.Delete(_dataFolder, recursive: true);
    }

    [Test]
    public async Task Read_WithoutAFile_GivesAnEmptyList(CancellationToken cancellationToken)
    {
        var list = await ReadAsync(cancellationToken);

        await Assert.That(list.GetProperty("hosts").GetArrayLength()).IsEqualTo(0);
        await Assert.That(list.GetProperty("isDamaged").GetBoolean()).IsFalse();
        await Assert.That(File.Exists(HostsFile)).IsFalse();
    }

    [Test]
    public async Task Add_OfEachKind_IsRememberedAfterARestart(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("hosts/add", new { name = " Core switch ", kind = "ssh", address = " admin@switch-1.example.com:2222 ", notes = "Rack 4\nTop" }, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "telnet", address = "192.0.2.7", notes = "" }, cancellationToken);
            var answer = await engine.CallAsync("hosts/add", new { name = "Console", kind = "serial", address = "/dev/ttyUSB0", notes = "", line = _line }, cancellationToken);
            await Assert.That(answer.GetProperty("hosts").GetArrayLength()).IsEqualTo(3);
        }

        var hosts = (await ReadAsync(cancellationToken)).GetProperty("hosts").EnumerateArray().ToList();

        await Assert.That(hosts.Select(Describe)).IsEquivalentTo(
        [
            "Core switch|ssh|admin@switch-1.example.com:2222|Rack 4\nTop",
            "|telnet|192.0.2.7|",
            "Console|serial|/dev/ttyUSB0|",
        ]);
        await Assert.That(hosts.Select(host => host.GetProperty("id").GetString()).Distinct().Count()).IsEqualTo(3);
        await Assert.That(JsonElement.DeepEquals(hosts[2].GetProperty("line"), JsonSerializer.SerializeToElement(_line))).IsTrue();
    }

    [Test]
    public async Task Add_OfAnSshHostWithoutAUsername_IsAllowed(CancellationToken cancellationToken)
    {
        await AddAsync("switch-1.example.com", cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("hosts")[0].GetProperty("address").GetString()).IsEqualTo("switch-1.example.com");
    }

    [Test]
    [Arguments("ssh", "", ErrorCodes.InvalidHost)]
    [Arguments("ssh", "ssh://switch-1", ErrorCodes.InvalidHost)]
    [Arguments("ssh", "switch-1:0", ErrorCodes.InvalidPort)]
    [Arguments("ssh", "a b@switch-1", ErrorCodes.InvalidUsername)]
    [Arguments("telnet", "admin@switch-1", ErrorCodes.UnexpectedUsername)]
    public async Task Add_OfAnAddressThatCannotBeRight_IsRefusedAndSavesNothing(string kind, string address, int code, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind, address, notes = "" }, cancellationToken)).IsEqualTo(code);
        await Assert.That(File.Exists(HostsFile)).IsFalse();
    }

    [Test]
    public async Task Add_OfOtherDetailsThatCannotBeRight_IsRefusedAndSavesNothing(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        const string Address = "switch-1";

        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "serial", address = " ", notes = "", line = _line }, cancellationToken)).IsEqualTo(ErrorCodes.InvalidSerialPort);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "serial", address = "COM3", notes = "" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = new string('a', 101), kind = "ssh", address = Address, notes = "" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "a\nb", kind = "ssh", address = Address, notes = "" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "ssh", address = Address, notes = new string('a', 10_001) }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(File.Exists(HostsFile)).IsFalse();
    }

    [Test]
    public async Task Add_WritesAFile_ForTheUserOnly(CancellationToken cancellationToken)
    {
        await AddAsync("switch-1", cancellationToken);

        await Assert.That(OperatingSystem.IsWindows() ? default : File.GetUnixFileMode(HostsFile)).IsEqualTo(OperatingSystem.IsWindows() ? default : UnixFileMode.UserRead | UnixFileMode.UserWrite);
    }

    [Test]
    public async Task Read_OfAFileFromThisVersion_StillWorks(CancellationToken cancellationToken)
    {
        // The form that users have on their disks. A newer Thirl has to read it as well.
        await File.WriteAllTextAsync(
            HostsFile,
            """
            {
              "hosts": [
                {
                  "id": "a",
                  "name": "Console",
                  "kind": "serial",
                  "address": "COM3",
                  "notes": "",
                  "line": { "baudRate": 9600, "dataBits": 8, "parity": "none", "stopBits": 1, "flowControl": "none", "dtr": true, "rts": true, "pasteWaitMilliseconds": 50 }
                },
                { "id": "b", "name": "", "kind": "ssh", "address": "switch-1", "notes": "" }
              ]
            }
            """,
            cancellationToken);

        var list = await ReadAsync(cancellationToken);

        await Assert.That(list.GetProperty("isDamaged").GetBoolean()).IsFalse();
        await Assert.That(list.GetProperty("hosts").GetArrayLength()).IsEqualTo(2);
    }

    [Test]
    [Arguments("")]
    [Arguments("null")]
    [Arguments("[]")]
    [Arguments("{}")]
    [Arguments("""{"hosts": null}""")]
    [Arguments("""{"hosts": [null]}""")]
    [Arguments("""{"hosts": [], "hosts": []}""")]
    [Arguments("""{"hosts": [], "fromANewerThirl": 1}""")]
    [Arguments("""{"hosts": [{"id": "a", "name": "", "kind": "ssh", "address": "switch 1", "notes": ""}]}""")]
    [Arguments("""{"hosts": [{"id": "a", "name": "", "kind": "rlogin", "address": "switch-1", "notes": ""}]}""")]
    [Arguments("""{"hosts": [{"id": "a", "name": "", "kind": "serial", "address": "COM3", "notes": ""}]}""")]
    [Arguments("""{"hosts": [{"id": "", "name": "", "kind": "ssh", "address": "switch-1", "notes": ""}]}""")]
    [Arguments("""{"hosts": [{"id": "a", "name": "", "kind": "ssh", "address": "switch-1", "notes": ""}, {"id": "a", "name": "", "kind": "ssh", "address": "switch-2", "notes": ""}]}""")]
    public async Task Read_OfADamagedFile_SaysSoAndLeavesIt(string text, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, text, cancellationToken);

        var list = await ReadAsync(cancellationToken);

        await Assert.That(list.GetProperty("isDamaged").GetBoolean()).IsTrue();
        await Assert.That(list.GetProperty("hosts").GetArrayLength()).IsEqualTo(0);
        await Assert.That(await File.ReadAllTextAsync(HostsFile, cancellationToken)).IsEqualTo(text);
    }

    [Test]
    public async Task Add_ToADamagedFile_KeepsACopyOfEach(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, "{ first", cancellationToken);
        await AddAsync("switch-1", cancellationToken);
        await File.WriteAllTextAsync(HostsFile, "{ second", cancellationToken);
        await AddAsync("switch-2", cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("hosts").GetArrayLength()).IsEqualTo(1);
        await Assert.That(await File.ReadAllTextAsync(HostsFile + ".damaged", cancellationToken)).IsEqualTo("{ first");
        await Assert.That(await File.ReadAllTextAsync(HostsFile + ".damaged-2", cancellationToken)).IsEqualTo("{ second");
    }

    [Test]
    public async Task ReadAndAdd_WhenTheFileCannotBeOpened_AreRefused(CancellationToken cancellationToken)
    {
        // A folder in its place, because the tests can run as a user whom no permission stops.
        Directory.CreateDirectory(HostsFile);
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("hosts/read", new { }, cancellationToken)).IsEqualTo(ErrorCodes.HostsUnavailable);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "" }, cancellationToken)).IsEqualTo(ErrorCodes.HostsUnavailable);
    }

    [Test]
    public async Task Change_OfEveryDetail_IsRememberedAndKeepsTheIdAndThePlace(CancellationToken cancellationToken)
    {
        await AddAsync("switch-1", cancellationToken);
        await AddAsync("switch-2", cancellationToken);
        var id = (await ReadAsync(cancellationToken)).GetProperty("hosts")[0].GetProperty("id").GetString();

        await using (var engine = new EngineClient(_dataFolder))
        {
            var answer = await engine.CallAsync("hosts/change", new { id, name = "Console", kind = "serial", address = "COM3", notes = "Rack 4", line = _line }, cancellationToken);
            await Assert.That(answer.GetProperty("hosts").EnumerateArray().Select(Describe)).IsEquivalentTo(["Console|serial|COM3|Rack 4", "|ssh|switch-2|"], CollectionOrdering.Matching);
        }

        var changed = (await ReadAsync(cancellationToken)).GetProperty("hosts")[0];
        await Assert.That(Describe(changed)).IsEqualTo("Console|serial|COM3|Rack 4");
        await Assert.That(changed.GetProperty("id").GetString()).IsEqualTo(id);
        await Assert.That(JsonElement.DeepEquals(changed.GetProperty("line"), JsonSerializer.SerializeToElement(_line))).IsTrue();
    }

    [Test]
    public async Task Change_ToAnAddressThatCannotBeRight_IsRefusedAndChangesNothing(CancellationToken cancellationToken)
    {
        await AddAsync("switch-1", cancellationToken);
        var before = await File.ReadAllTextAsync(HostsFile, cancellationToken);
        await using var engine = new EngineClient(_dataFolder);
        var id = (await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts")[0].GetProperty("id").GetString();

        await Assert.That(await engine.RefusalAsync("hosts/change", new { id, name = "", kind = "ssh", address = "switch-1:0", notes = "" }, cancellationToken)).IsEqualTo(ErrorCodes.InvalidPort);
        await Assert.That(await File.ReadAllTextAsync(HostsFile, cancellationToken)).IsEqualTo(before);
    }

    [Test]
    public async Task Delete_OfOneOfTwoEqualHosts_LeavesTheOthers(CancellationToken cancellationToken)
    {
        await AddAsync("switch-1", cancellationToken);
        await AddAsync("switch-1", cancellationToken);
        await AddAsync("switch-2", cancellationToken);
        var hosts = (await ReadAsync(cancellationToken)).GetProperty("hosts").EnumerateArray().Select(host => host.GetProperty("id").GetString()).ToList();

        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("hosts/delete", new { id = hosts[0] }, cancellationToken);
        }

        var left = (await ReadAsync(cancellationToken)).GetProperty("hosts").EnumerateArray().Select(host => host.GetProperty("id").GetString());
        await Assert.That(left).IsEquivalentTo([hosts[1], hosts[2]], CollectionOrdering.Matching);
    }

    [Test]
    public async Task ChangeAndDelete_OfAHostThatIsNotThere_AreRefused(CancellationToken cancellationToken)
    {
        await AddAsync("switch-1", cancellationToken);
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("hosts/change", new { id = "gone", name = "", kind = "ssh", address = "switch-1", notes = "" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(await engine.RefusalAsync("hosts/delete", new { id = "gone" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
    }

    [Test]
    public async Task ChangeAndDelete_InADamagedFile_AreRefusedAndLeaveIt(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, "{ damaged", cancellationToken);
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("hosts/change", new { id = "a", name = "", kind = "ssh", address = "switch-1", notes = "" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(await engine.RefusalAsync("hosts/delete", new { id = "a" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(await File.ReadAllTextAsync(HostsFile, cancellationToken)).IsEqualTo("{ damaged");
        await Assert.That(File.Exists(HostsFile + ".damaged")).IsFalse();
    }

    private static string Describe(JsonElement host)
    {
        string[] shown = ["name", "kind", "address", "notes"];
        return string.Join('|', shown.Select(name => host.GetProperty(name).GetString()));
    }

    private async Task<JsonElement> ReadAsync(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        return await engine.CallAsync("hosts/read", null, cancellationToken);
    }

    private async Task AddAsync(string address, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address, notes = "" }, cancellationToken);
    }
}
