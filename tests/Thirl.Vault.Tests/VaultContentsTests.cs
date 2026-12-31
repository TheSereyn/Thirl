using System.Text;

namespace Thirl.Vault.Tests;

/// <summary>What the inside of a vault may look like. Everything else counts as damaged.</summary>
public sealed class VaultContentsTests
{
    private const string Valid = """{"id":"a1","name":"Core","password":"eA==","hosts":["switch-1.example.com:22"]}""";

    [Test]
    [Arguments("""{"passwords":[]}""", 0)]
    [Arguments("""{"passwords":[]}      """, 0)]
    [Arguments($$"""{"passwords":[{{Valid}}]}""", 1)]
    [Arguments("""{"passwords":[{"hosts":[],"password":"eA==","name":"\u0043ore","id":"a1"}]}""", 1)]
    [Arguments("""{"passwords":[{"refused":true,"id":"a1","name":"Core","password":"eA==","hosts":[]}]}""", 1)]
    public async Task Parse_OfWhatIsRight_ReadsIt(string json, int count)
    {
        using var contents = VaultContents.Parse(Encoding.UTF8.GetBytes(json));

        await Assert.That(contents.Entries.Count).IsEqualTo(count);
    }

    [Test]
    [Arguments("")]
    [Arguments("{}")]
    [Arguments("[]")]
    [Arguments("""{"passwords":[]} x""")]
    [Arguments("""{"passwords":[],"more":1}""")]
    [Arguments("""{"passwords":null}""")]
    [Arguments("""{"passwords":[1]}""")]
    [Arguments("""{"passwords":[{"id":"a1"}]}""")]
    [Arguments($$"""{"passwords":[{{Valid}},{{Valid}}]}""")]
    [Arguments($$"""{"passwords":[{{Valid}},{"id":"a2","name":"CORE","password":"eA==","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","id":"a2","name":"Core","password":"eA==","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":[],"more":1}]}""")]
    [Arguments("""{"passwords":[{"id":"","name":"Core","password":"eA==","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"a\nb","password":"eA==","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"e A=","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"\u0065A==","hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":5,"hosts":[]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":["switch-1.example.com"]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":["Switch-1.example.com:22"]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":["a:22","a:22"]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":[null]}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":[],"refused":false}]}""")]
    [Arguments("""{"passwords":[{"id":"a1","name":"Core","password":"eA==","hosts":[],"refused":true,"refused":true}]}""")]
    public async Task Parse_OfAnythingElse_IsRefused(string json)
    {
        await Assert.That(() => VaultContents.Parse(Encoding.UTF8.GetBytes(json))).ThrowsExactly<FormatException>();
    }

    [Test]
    public async Task Write_OfLongNamesThatNeedEscapes_HasRoomForThem()
    {
        using var contents = new VaultContents();
        var name = new string('\u4e2d', VaultContents.LongestName);
        contents.Add(name, Sessions.Secret.Of(new string('x', VaultContents.LongestPassword)), new Sessions.HostPlace("switch-1.example.com", 65535));

        using var json = contents.Write();
        using var read = VaultContents.Parse(json.Bytes.Span);

        await Assert.That(json.Bytes.Length % 4096).IsEqualTo(0);
        await Assert.That(read.Entries[0].Name).IsEqualTo(name);
        await Assert.That(read.Entries[0].Password.Bytes.Length).IsEqualTo(VaultContents.LongestPassword);
    }
}
