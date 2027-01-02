using System.Text.Json;
using StreamJsonRpc;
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
            // The interface knows the new one by that.
            await Assert.That(answer.GetProperty("hosts").EnumerateArray().Last().GetProperty("name").GetString()).IsEqualTo("Console");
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
    [Arguments("admin:hunter2@switch-1")]
    [Arguments(":hunter2@switch-1:2222")]
    [Arguments("admin@example.com:hunter2@switch-1")]
    [Arguments("admin:hunter2@more@[2001:db8::7]:2222")]
    public async Task AddAndChange_OfAnAddressThatCanHoldAPassword_AreRefusedWithoutRepeatingIt(string address, CancellationToken cancellationToken)
    {
        await AddAsync("admin@switch-1", cancellationToken);
        var before = await File.ReadAllTextAsync(HostsFile, cancellationToken);
        await using var engine = new EngineClient(_dataFolder);
        var id = (await engine.CallAsync("hosts/read", null, cancellationToken)).GetProperty("hosts")[0].GetProperty("id").GetString();

        foreach (var (method, request) in new (string, object)[]
        {
            ("hosts/add", new { name = "", kind = "ssh", address, notes = "" }),
            ("hosts/change", new { id, name = "", kind = "ssh", address, notes = "" }),
        })
        {
            var error = await Assert.That(() => engine.CallAsync(method, request, cancellationToken)).Throws<RemoteRpcException>();
            await Assert.That((int?)error?.ErrorCode).IsEqualTo(ErrorCodes.PasswordInAddress);
            await Assert.That($"{error} {error?.ErrorData}").DoesNotContain("hunter2");
        }

        await Assert.That(await File.ReadAllTextAsync(HostsFile, cancellationToken)).IsEqualTo(before);
    }

    [Test]
    [Arguments("admin@[2001:db8::7]:2222")]
    [Arguments("admin@example.com@switch-1:2222")]
    public async Task Add_OfAnAddressWithAColonAfterTheUsername_IsAllowed(string address, CancellationToken cancellationToken)
    {
        await AddAsync(address, cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("hosts")[0].GetProperty("address").GetString()).IsEqualTo(address);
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
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "telnet", address = Address, notes = "", allowsOlderAlgorithms = true }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "telnet", address = "console-1", notes = "", keyFile = "/key" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "ssh", address = Address, notes = "", keyFile = new string('a', 4097) }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "ssh", address = Address, notes = "", keyFile = "/key", newPassword = "secret" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "ssh", address = Address, notes = "", agent = new { }, newPassword = "secret" }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(File.Exists(HostsFile)).IsFalse();
    }

    [Test]
    public async Task Add_OfAHostWithAKeyFile_RemembersOnlyWhereItIs(CancellationToken cancellationToken)
    {
        // From another system, because the user can take the list along.
        const string KeyFile = """C:\Users\kim\.ssh\id_ed25519""";
        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", keyFile = KeyFile }, cancellationToken);
        }

        var host = (await ReadAsync(cancellationToken)).GetProperty("hosts")[0];

        await Assert.That(host.GetProperty("keyFile").GetString()).IsEqualTo(KeyFile);
    }

    [Test]
    public async Task Add_OfAHostWithTheAgent_RemembersWhichKey(CancellationToken cancellationToken)
    {
        const string Key = "SHA256:47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU";
        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", agent = new { key = Key } }, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-2", notes = "", agent = new { } }, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-3", notes = "" }, cancellationToken);
        }

        var agents = (await ReadAsync(cancellationToken)).GetProperty("hosts").EnumerateArray().Select(host => host.TryGetProperty("agent", out var agent) ? agent.GetRawText() : null).ToList();

        await Assert.That(agents[0]).Contains("47DEQpj8HBSa");
        await Assert.That(agents[1]).IsNotNull();
        await Assert.That(agents[2]).IsNull();
        // An earlier Thirl reads the file as long as no host uses the agent, so the member is there for two hosts only.
        await Assert.That((await File.ReadAllTextAsync(HostsFile, cancellationToken)).Split("\"agent\"")).Count().IsEqualTo(3);
    }

    [Test]
    public async Task AddAndChange_OfAHostWithOlderAlgorithms_AreRememberedOnlyWhileItAllowsThem(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", allowsOlderAlgorithms = true }, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-2", notes = "" }, cancellationToken);
        }

        var hosts = (await ReadAsync(cancellationToken)).GetProperty("hosts").EnumerateArray().ToList();
        await Assert.That(hosts.Select(AllowsOlder)).IsEquivalentTo([true, false], CollectionOrdering.Matching);

        await using (var engine = new EngineClient(_dataFolder))
        {
            await engine.CallAsync("hosts/change", new { id = hosts[0].GetProperty("id").GetString(), name = "", kind = "ssh", address = "switch-1", notes = "", allowsOlderAlgorithms = false }, cancellationToken);
        }

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("hosts").EnumerateArray().Any(AllowsOlder)).IsFalse();
        // An earlier Thirl reads a file without it, and takes one with it for damaged.
        await Assert.That(await File.ReadAllTextAsync(HostsFile, cancellationToken)).DoesNotContain("lgorithms");

        static bool AllowsOlder(JsonElement host)
        {
            return host.TryGetProperty("allowsOlderAlgorithms", out var allows) && allows.GetBoolean();
        }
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
    [Arguments("admin:hunter2@switch-1:2222", "admin@switch-1:2222")]
    [Arguments("admin@example.com:hunter2@more@switch-1", "admin@example.com@switch-1")]
    [Arguments(":hunter2@switch-1", "switch-1")]
    public async Task Read_OfAnAddressWithAPassword_TakesItOutOfTheFileAndSaysSoOnce(string address, string left, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, WithPassword(address), cancellationToken);

        var first = await ReadAsync(cancellationToken);
        var second = await ReadAsync(cancellationToken);

        await Assert.That(first.GetProperty("passwordsRemovedFrom").GetRawText()).IsEqualTo("""["a"]""");
        await Assert.That(first.GetProperty("arePasswordsStillInFile").GetBoolean()).IsFalse();
        await Assert.That(second.GetProperty("passwordsRemovedFrom").GetArrayLength()).IsEqualTo(0);
        foreach (var list in new[] { first, second })
        {
            await Assert.That(list.GetProperty("isDamaged").GetBoolean()).IsFalse();
            await Assert.That(list.GetProperty("hosts").EnumerateArray().Select(Describe)).IsEquivalentTo([$"Core|ssh|{left}|Rack 4", "|telnet|192.0.2.7|"], CollectionOrdering.Matching);
        }

        await Assert.That(await ReadFolderAsync(cancellationToken)).DoesNotContain("hunter2");
    }

    [Test]
    public async Task Read_OfAPasswordThatCannotBeTakenOutOfTheFile_StillGivesTheHostsAndSaysSo(CancellationToken cancellationToken)
    {
        if (OperatingSystem.IsWindows() || Environment.IsPrivilegedProcess)
        {
            Skip.Test("Nothing stops this user from writing.");
            return;
        }

        await ReadAsync(cancellationToken);
        await File.WriteAllTextAsync(HostsFile, WithPassword("admin:hunter2@switch-1"), cancellationToken);
        // The file for the lock is there already, so only the new list cannot be written.
        File.SetUnixFileMode(_dataFolder, UnixFileMode.UserRead | UnixFileMode.UserExecute);
        try
        {
            var list = await ReadAsync(cancellationToken);

            await Assert.That(list.GetProperty("hosts")[0].GetProperty("address").GetString()).IsEqualTo("admin@switch-1");
            await Assert.That(list.GetProperty("passwordsRemovedFrom").GetRawText()).IsEqualTo("""["a"]""");
            await Assert.That(list.GetProperty("arePasswordsStillInFile").GetBoolean()).IsTrue();
        }
        finally
        {
            File.SetUnixFileMode(_dataFolder, UnixFileMode.UserRead | UnixFileMode.UserWrite | UnixFileMode.UserExecute);
        }
    }

    [Test]
    public async Task Add_ToAFileWithAPassword_TakesItOutAsWell(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, WithPassword("admin:hunter2@switch-1"), cancellationToken);

        await AddAsync("switch-2", cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("hosts").GetArrayLength()).IsEqualTo(3);
        await Assert.That(await ReadFolderAsync(cancellationToken)).DoesNotContain("hunter2");
    }

    [Test]
    [Arguments("\"address\": \"admin:hunter2@switch-1\", \"notes\": \"Zürich 10:30 a@b\"", "\"address\": \"admin@switch-1\", \"notes\": \"Zürich 10:30 a@b\"")]
    [Arguments("\"Address\" :\"EXAMPLE\\\\admin:hunter\\\"hunter2@switch-1:22\"", "\"Address\" :\"EXAMPLE\\\\admin@switch-1:22\"")]
    [Arguments("\"address\": \"admin@[2001:db8::7]:22\", \"x\": \"a@b\"", "\"address\": \"admin@[2001:db8::7]:22\", \"x\": \"a@b\"")]
    [Arguments("\"address\": \"admin:hunter2", "\"address\": \"admin")]
    public async Task Add_ToADamagedFileWithAPassword_LeavesItOutOfTheCopy(string damaged, string copy, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, "{ " + damaged, cancellationToken);

        await AddAsync("switch-2", cancellationToken);

        await Assert.That(await File.ReadAllTextAsync(HostsFile + ".damaged", cancellationToken)).IsEqualTo("{ " + copy);
        await Assert.That(await ReadFolderAsync(cancellationToken)).DoesNotContain("hunter2");
        await Assert.That(OperatingSystem.IsWindows() ? default : File.GetUnixFileMode(HostsFile + ".damaged")).IsEqualTo(OperatingSystem.IsWindows() ? default : UnixFileMode.UserRead | UnixFileMode.UserWrite);
    }

    [Test]
    public async Task Add_ToADamagedFileThatIsNotText_KeepsEveryByte(CancellationToken cancellationToken)
    {
        byte[] damaged = [0x7b, 0xff, 0x00, 0xc3, 0x0d, 0x0a];
        await File.WriteAllBytesAsync(HostsFile, damaged, cancellationToken);

        await AddAsync("switch-1", cancellationToken);

        await Assert.That(await File.ReadAllBytesAsync(HostsFile + ".damaged", cancellationToken)).IsEquivalentTo(damaged, CollectionOrdering.Matching);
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

    [Test]
    public async Task AddFolder_InsideAnother_IsRememberedWithItsHosts(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var site = await AddFolderAsync(engine, " Site A ", null, cancellationToken);
            var rack = await AddFolderAsync(engine, "Rack 4", site, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", folderId = rack }, cancellationToken);
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["Site A/", "Site A/Rack 4/", "Site A/Rack 4/switch-1"]);
    }

    [Test]
    public async Task Change_ToAnotherFolderOrNone_MovesTheHost(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var first = await AddFolderAsync(engine, "First", null, cancellationToken);
            var second = await AddFolderAsync(engine, "Second", null, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", folderId = first }, cancellationToken);
            var list = await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-2", notes = "", folderId = first }, cancellationToken);
            string? IdOf(int index)
            {
                return list.GetProperty("hosts")[index].GetProperty("id").GetString();
            }

            await engine.CallAsync("hosts/change", new { id = IdOf(0), name = "", kind = "ssh", address = "switch-1", notes = "", folderId = second }, cancellationToken);
            await engine.CallAsync("hosts/change", new { id = IdOf(1), name = "", kind = "ssh", address = "switch-2", notes = "" }, cancellationToken);
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["First/", "Second/", "Second/switch-1", "switch-2"]);
    }

    [Test]
    public async Task RenameFolder_WithAnotherInside_KeepsWhatItHolds(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var folder = await AddFolderAsync(engine, "Rack", null, cancellationToken);
            await AddFolderAsync(engine, "Inside", folder, cancellationToken);
            // The same name in other capitals is no other folder.
            await engine.CallAsync("hosts/renameFolder", new { id = folder, name = "RACK" }, cancellationToken);
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["RACK/", "RACK/Inside/"]);
    }

    [Test]
    public async Task MoveFolder_IntoAnotherOrToTheTop_TakesAllThatIsInIt(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var site = await AddFolderAsync(engine, "Site", null, cancellationToken);
            var row = await AddFolderAsync(engine, "Row", null, cancellationToken);
            var rack = await AddFolderAsync(engine, "Rack", row, cancellationToken);
            var store = await AddFolderAsync(engine, "Store", site, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", folderId = rack }, cancellationToken);

            await engine.CallAsync("hosts/moveFolder", new { id = row, parentId = site }, cancellationToken);
            await engine.CallAsync("hosts/moveFolder", new { id = store }, cancellationToken);
            // To where it is already.
            await engine.CallAsync("hosts/moveFolder", new { id = rack, parentId = row }, cancellationToken);
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["Site/", "Site/Row/", "Site/Row/Rack/", "Site/Row/Rack/switch-1", "Store/"]);
    }

    [Test]
    public async Task MoveFolder_IntoItselfOrToANameThatIsTaken_IsRefusedAndChangesNothing(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var site = await AddFolderAsync(engine, "Site", null, cancellationToken);
            var row = await AddFolderAsync(engine, "Row", site, cancellationToken);
            var rack = await AddFolderAsync(engine, "Rack", row, cancellationToken);
            var other = await AddFolderAsync(engine, "RACK", null, cancellationToken);
            foreach (var (id, parentId, code) in new[]
            {
                (site, site, ErrorCodes.FolderInsideItself),
                (site, rack, ErrorCodes.FolderInsideItself),
                (other, row, ErrorCodes.FolderNameTaken),
                (rack, null, ErrorCodes.FolderNameTaken),
                (rack, "gone", ErrorCodes.UnknownHost),
                ("gone", row, ErrorCodes.UnknownHost),
            })
            {
                await Assert.That(await engine.RefusalAsync("hosts/moveFolder", new { id, parentId }, cancellationToken)).IsEqualTo(code);
            }
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["Site/", "Site/Row/", "Site/Row/Rack/", "RACK/"]);
    }

    [Test]
    public async Task MoveFolder_CountsTheLevelsInside_AndAllowsTen(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        string? eighth = null;
        string? seventh = null;
        for (var level = 1; level <= 8; level++)
        {
            seventh = eighth;
            eighth = await AddFolderAsync(engine, $"Level {level}", eighth, cancellationToken);
        }

        var row = await AddFolderAsync(engine, "Row", null, cancellationToken);
        var rack = await AddFolderAsync(engine, "Rack", row, cancellationToken);
        await AddFolderAsync(engine, "Shelf", rack, cancellationToken);

        await Assert.That(await engine.RefusalAsync("hosts/moveFolder", new { id = row, parentId = eighth }, cancellationToken)).IsEqualTo(ErrorCodes.FolderTooDeep);
        await engine.CallAsync("hosts/moveFolder", new { id = row, parentId = seventh }, cancellationToken);
    }

    [Test]
    public async Task DeleteFolder_WithOthersInside_DeletesWhatTheyHoldAndNothingElse(CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var site = await AddFolderAsync(engine, "Site", null, cancellationToken);
            var rack = await AddFolderAsync(engine, "Rack", site, cancellationToken);
            var other = await AddFolderAsync(engine, "Other", null, cancellationToken);
            foreach (var (address, folderId) in new[] { ("switch-1", site), ("switch-2", rack), ("switch-3", other), ("switch-4", null) })
            {
                await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address, notes = "", folderId }, cancellationToken);
            }

            await engine.CallAsync("hosts/deleteFolder", new { id = site, hosts = 2, folders = 1 }, cancellationToken);
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["Other/", "Other/switch-3", "switch-4"]);
    }

    [Test]
    [Arguments(0, 1)]
    [Arguments(1, 0)]
    [Arguments(2, 1)]
    public async Task DeleteFolder_ThatHoldsSomethingElseThanTheUserWasTold_IsRefused(int hosts, int folders, CancellationToken cancellationToken)
    {
        await using (var engine = new EngineClient(_dataFolder))
        {
            var site = await AddFolderAsync(engine, "Site", null, cancellationToken);
            var folderId = await AddFolderAsync(engine, "Rack", site, cancellationToken);
            await engine.CallAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", folderId }, cancellationToken);

            await Assert.That(await engine.RefusalAsync("hosts/deleteFolder", new { id = site, hosts, folders }, cancellationToken)).IsEqualTo(ErrorCodes.FolderChanged);
        }

        await Assert.That(await DescribeTreeAsync(cancellationToken)).IsEquivalentTo(["Site/", "Site/Rack/", "Site/Rack/switch-1"]);
    }

    [Test]
    public async Task AddAndRenameFolder_ToANameThatIsTakenThere_AreRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        var site = await AddFolderAsync(engine, "Site", null, cancellationToken);
        var other = await AddFolderAsync(engine, "Other", null, cancellationToken);

        await Assert.That(await engine.RefusalAsync("hosts/addFolder", new { name = " SITE " }, cancellationToken)).IsEqualTo(ErrorCodes.FolderNameTaken);
        await Assert.That(await engine.RefusalAsync("hosts/renameFolder", new { id = other, name = "site" }, cancellationToken)).IsEqualTo(ErrorCodes.FolderNameTaken);
        // But not in another folder.
        await AddFolderAsync(engine, "Site", site, cancellationToken);
    }

    [Test]
    public async Task AddFolder_BeyondTenLevels_IsRefused(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);
        string? parentId = null;
        for (var level = 1; level <= 10; level++)
        {
            parentId = await AddFolderAsync(engine, $"Level {level}", parentId, cancellationToken);
        }

        await Assert.That(await engine.RefusalAsync("hosts/addFolder", new { name = "Level 11", parentId }, cancellationToken)).IsEqualTo(ErrorCodes.FolderTooDeep);
    }

    [Test]
    [Arguments("")]
    [Arguments("  ")]
    [Arguments("a\nb")]
    public async Task AddFolder_WithANameThatCannotBeRight_IsRefusedAndSavesNothing(string name, CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("hosts/addFolder", new { name }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(await engine.RefusalAsync("hosts/addFolder", new { name = new string('a', 101) }, cancellationToken)).IsEqualTo(InvalidParams);
        await Assert.That(File.Exists(HostsFile)).IsFalse();
    }

    [Test]
    public async Task AnyChange_InAFolderThatIsNotThere_IsRefusedAndSavesNothing(CancellationToken cancellationToken)
    {
        await using var engine = new EngineClient(_dataFolder);

        await Assert.That(await engine.RefusalAsync("hosts/add", new { name = "", kind = "ssh", address = "switch-1", notes = "", folderId = "gone" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(await engine.RefusalAsync("hosts/addFolder", new { name = "Rack", parentId = "gone" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(await engine.RefusalAsync("hosts/renameFolder", new { id = "gone", name = "Rack" }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(await engine.RefusalAsync("hosts/deleteFolder", new { id = "gone", hosts = 0, folders = 0 }, cancellationToken)).IsEqualTo(ErrorCodes.UnknownHost);
        await Assert.That(File.Exists(HostsFile)).IsFalse();
    }

    [Test]
    [Arguments("""{"id": "a", "name": ""}""")]
    [Arguments("""{"id": "", "name": "Rack"}""")]
    [Arguments("""{"id": "a", "name": "Rack", "parentId": "gone"}""")]
    [Arguments("""{"id": "a", "name": "Rack", "parentId": "a"}""")]
    [Arguments("""{"id": "a", "name": "Rack", "parentId": "b"}, {"id": "b", "name": "Row", "parentId": "a"}""")]
    [Arguments("""{"id": "a", "name": "Rack"}, {"id": "a", "name": "Row"}""")]
    [Arguments("""{"id": "a", "name": "Rack"}, {"id": "b", "name": "rack"}""")]
    [Arguments("null")]
    public async Task Read_OfFoldersThatCannotBeRight_SaysThatTheFileIsDamaged(string folders, CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, $$"""{"hosts": [], "folders": [{{folders}}]}""", cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("isDamaged").GetBoolean()).IsTrue();
    }

    [Test]
    public async Task Read_OfAHostInAFolderThatIsNotThere_SaysThatTheFileIsDamaged(CancellationToken cancellationToken)
    {
        await File.WriteAllTextAsync(HostsFile, """{"hosts": [{"id": "a", "name": "", "kind": "ssh", "address": "switch-1", "notes": "", "folderId": "gone"}], "folders": []}""", cancellationToken);

        await Assert.That((await ReadAsync(cancellationToken)).GetProperty("isDamaged").GetBoolean()).IsTrue();
    }

    /// <summary>A file from before such an address was refused. The first of its two hosts has the address.</summary>
    private static string WithPassword(string address)
    {
        return $$"""
            {
              "hosts": [
                { "id": "a", "name": "Core", "kind": "ssh", "address": "{{address}}", "notes": "Rack 4" },
                { "id": "b", "name": "", "kind": "telnet", "address": "192.0.2.7", "notes": "" }
              ],
              "folders": []
            }
            """;
    }

    /// <summary>The text of every file in the data folder.</summary>
    private async Task<string> ReadFolderAsync(CancellationToken cancellationToken)
    {
        var texts = await Task.WhenAll(Directory.GetFiles(_dataFolder).Select(file => File.ReadAllTextAsync(file, cancellationToken)));
        return string.Join('\n', texts);
    }

    /// <returns>The id of the new folder.</returns>
    private static async Task<string?> AddFolderAsync(EngineClient engine, string name, string? parentId, CancellationToken cancellationToken)
    {
        var list = await engine.CallAsync("hosts/addFolder", new { name, parentId }, cancellationToken);
        return list.GetProperty("folders").EnumerateArray().Last().GetProperty("id").GetString();
    }

    /// <summary>Each folder and host in the file, with the folders that it is in.</summary>
    private async Task<List<string>> DescribeTreeAsync(CancellationToken cancellationToken)
    {
        var list = await ReadAsync(cancellationToken);
        var folders = list.GetProperty("folders").EnumerateArray().ToDictionary(folder => folder.GetProperty("id").GetString()!);
        string PathOf(JsonElement item, string name)
        {
            return item.TryGetProperty(name, out var id) && id.GetString() is { } parent ? PathOf(folders[parent], "parentId") + folders[parent].GetProperty("name").GetString() + "/" : "";
        }

        return
        [
            .. folders.Values.Select(folder => PathOf(folder, "parentId") + folder.GetProperty("name").GetString() + "/"),
            .. list.GetProperty("hosts").EnumerateArray().Select(host => PathOf(host, "folderId") + host.GetProperty("address").GetString()),
        ];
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
