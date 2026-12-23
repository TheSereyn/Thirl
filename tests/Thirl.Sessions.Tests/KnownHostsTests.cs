namespace Thirl.Sessions.Tests;

public sealed class KnownHostsTests
{
    // Real public keys, made with ssh-keygen for this test.
    private const string Ed25519 = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIA4vl/3kMP6CvyuUuq75LBTWnH1KUZhWakTJJdJq08zE";
    private const string OtherEd25519 = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAICTYwj2OScE110t7RvTQHkZE3G5H9jGsAg5zCz2X5jET";
    private const string Ecdsa = "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBLmICN6Heb3fgYtCvKXaLUV2Z38IAzj85GO9qBV5x4e7NpZ2Tb5F9KFwOOYToGEnbw/CENbEz+O5uumDgfnlPtU=";

    [Test]
    [Arguments("web-01 " + Ed25519, "deploy@web-01")]
    [Arguments("web-01 " + Ed25519, "someone-else@web-01")]
    [Arguments("web-01 " + Ed25519, "deploy@WEB-01")]
    [Arguments("Web-01 " + Ed25519, "deploy@web-01:22")]
    [Arguments("web-01,192.0.2.7 " + Ed25519, "deploy@192.0.2.7")]
    [Arguments("[web-01]:2222 " + Ed25519, "deploy@web-01:2222")]
    [Arguments("[web-01]:22 " + Ed25519, "deploy@web-01")]
    [Arguments("::1 " + Ed25519, "deploy@[::1]")]
    [Arguments("[::1]:2222 " + Ed25519, "deploy@[0:0::1]:2222")]
    [Arguments("web-01\t" + Ed25519 + " with a comment", "deploy@web-01")]
    [Arguments("# a comment\r\n\r\nweb-01 " + Ed25519 + "\r\n", "deploy@web-01")]
    public async Task KeysOf_ATrustedHost_FindsItsKey(string text, string address)
    {
        var keys = KnownHosts.Parse(text).KeysOf(Address(address));

        await Assert.That(keys).IsEquivalentTo([Key(Ed25519)]);
    }

    [Test]
    [Arguments("", "deploy@web-01")]
    [Arguments("# web-01 " + Ed25519, "deploy@web-01")]
    [Arguments("web-01 " + Ed25519, "deploy@web-02")]
    [Arguments("web-01 " + Ed25519, "deploy@web-01.example.com")]
    [Arguments("web-01 " + Ed25519, "deploy@web-01:2222")]
    [Arguments("[web-01]:2222 " + Ed25519, "deploy@web-01")]
    [Arguments("[web-01]:2222 " + Ed25519, "deploy@web-01:22222")]
    public async Task KeysOf_AnotherHostOrPort_FindsNothing(string text, string address)
    {
        await Assert.That(KnownHosts.Parse(text).KeysOf(Address(address))).IsEmpty();
    }

    [Test]
    public async Task KeysOf_AHostWithSeveralKeys_FindsThemInOrder()
    {
        var hosts = KnownHosts.Parse($"web-01 {Ecdsa}\nweb-02 {OtherEd25519}\nweb-01 {Ed25519}\n");

        await Assert.That(string.Join(' ', hosts.KeysOf(Address("deploy@web-01")).Select(key => key.Type))).IsEqualTo("ecdsa-sha2-nistp256 ssh-ed25519");
    }

    [Test]
    [Arguments("web-01")]
    [Arguments("web-01 ssh-ed25519")]
    [Arguments("web-01 ssh-ed25519 not-base64!")]
    [Arguments("web-01 ssh-ed25519 AAAA")]
    [Arguments("web-01 ssh-rsa AAAAC3NzaC1lZDI1NTE5AAAAIA4vl/3kMP6CvyuUuq75LBTWnH1KUZhWakTJJdJq08zE")]
    [Arguments("\0\0\0\0")]
    [Arguments("web-* " + Ed25519)]
    [Arguments("web-0? " + Ed25519)]
    [Arguments("!web-01,web-02 " + Ed25519)]
    [Arguments("|1|c2FsdA==|aGFzaA== " + Ed25519)]
    [Arguments("@revoked web-01 " + Ed25519)]
    [Arguments("@cert-authority web-01 " + Ed25519)]
    [Arguments("web-01, " + Ed25519)]
    [Arguments("[web-01 " + Ed25519)]
    [Arguments("[web-01]:ssh " + Ed25519)]
    public async Task Parse_ALineItCannotUse_RefusesTheWholeFile(string line)
    {
        await Assert.That(() => KnownHosts.Parse($"web-09 {Ed25519}\n{line}\n")).Throws<FormatException>().WithMessageContaining("line 2", StringComparison.Ordinal);
    }

    [Test]
    public async Task WithKey_ForANewHost_KeepsTheRestAsItIs()
    {
        var before = $"# mine\nweb-02 {Ecdsa} a comment\n";

        var after = KnownHosts.Parse(before).WithKey(Address("deploy@Web-01"), Key(Ed25519));

        await Assert.That(after.ToString()).IsEqualTo($"{before}web-01 {Ed25519}\n");
    }

    [Test]
    public async Task WithKey_ForAnotherPort_WritesThePort()
    {
        var after = KnownHosts.Parse($"web-01 {Ed25519}\n").WithKey(Address("deploy@web-01:2222"), Key(OtherEd25519));

        await Assert.That(after.ToString()).IsEqualTo($"web-01 {Ed25519}\n[web-01]:2222 {OtherEd25519}\n");
    }

    [Test]
    public async Task WithKey_ForATrustedHost_ReplacesEveryKeyOfThatHostOnly()
    {
        var hosts = KnownHosts.Parse($"web-01 {Ecdsa}\nweb-02,web-01 {Ed25519} both\n[web-01]:2222 {Ed25519}\n");

        var after = hosts.WithKey(Address("deploy@web-01"), Key(OtherEd25519));

        await Assert.That(after.KeysOf(Address("deploy@web-01"))).IsEquivalentTo([Key(OtherEd25519)]);
        await Assert.That(after.KeysOf(Address("deploy@web-02"))).IsEquivalentTo([Key(Ed25519)]);
        await Assert.That(after.KeysOf(Address("deploy@web-01:2222"))).IsEquivalentTo([Key(Ed25519)]);
        await Assert.That(KnownHosts.Parse(after.ToString()).ToString()).IsEqualTo(after.ToString());
    }

    private static HostAddress Address(string text)
    {
        HostAddress.Parse(text, out var address);
        return address ?? throw new ArgumentException("Not an address.", nameof(text));
    }

    private static HostKey Key(string text)
    {
        return HostKey.FromBytes(Convert.FromBase64String(text.Split(' ')[1]));
    }
}
