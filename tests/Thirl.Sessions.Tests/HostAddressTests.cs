namespace Thirl.Sessions.Tests;

public sealed class HostAddressTests
{
    [Test]
    [Arguments("deploy@web-01", "deploy", "web-01", 22)]
    [Arguments("deploy@web-01:2222", "deploy", "web-01", 2222)]
    [Arguments("  deploy@web-01  ", "deploy", "web-01", 22)]
    [Arguments("deploy@web-01.example.com", "deploy", "web-01.example.com", 22)]
    [Arguments("deploy@Web-01", "deploy", "web-01", 22)]
    [Arguments("deploy@my_host", "deploy", "my_host", 22)]
    [Arguments("deploy@münchen.example", "deploy", "xn--mnchen-3ya.example", 22)]
    [Arguments("user@corp.example@web-01", "user@corp.example", "web-01", 22)]
    [Arguments("CORP\\user@web-01", "CORP\\user", "web-01", 22)]
    [Arguments("root@192.0.2.7", "root", "192.0.2.7", 22)]
    [Arguments("root@192.0.2.7:65535", "root", "192.0.2.7", 65535)]
    [Arguments("root@::1", "root", "::1", 22)]
    [Arguments("root@[::1]", "root", "::1", 22)]
    [Arguments("root@[::1]:2222", "root", "::1", 2222)]
    [Arguments("root@2001:DB8:0:0::7", "root", "2001:db8::7", 22)]
    [Arguments("root@[fe80::1%eth0]:22", "root", "fe80::1%eth0", 22)]
    [Arguments("deploy@web-01.example.com.", "deploy", "web-01.example.com", 22)]
    [Arguments("root@192.0.2.7.", "root", "192.0.2.7", 22)]
    [Arguments("root@::ffff:192.0.2.7", "root", "192.0.2.7", 22)]
    public async Task Parse_AnAddress_FindsItsParts(string text, string username, string host, int port)
    {
        var problem = HostAddress.Parse(text, out var address);

        await Assert.That(problem).IsNull();
        await Assert.That((address?.Username, address?.Host, address?.Port)).IsEqualTo((username, host, port));
    }

    [Test]
    [Arguments("web-01")]
    [Arguments("web-01:2222")]
    [Arguments("192.0.2.7")]
    [Arguments("::1")]
    [Arguments("[::1]:2222")]
    public async Task Parse_WithoutAUsername_SaysThatOnlyThatIsMissing(string text)
    {
        await Assert.That(HostAddress.Parse(text, out var address)).IsEqualTo(AddressProblem.MissingUsername);
        await Assert.That(address).IsNull();
        await Assert.That(HostAddress.Parse($"deploy@{text}", out _)).IsNull();
    }

    [Test]
    [Arguments("")]
    [Arguments("   ")]
    [Arguments("deploy@")]
    [Arguments("deploy@:22")]
    [Arguments("web 01")]
    [Arguments("deploy@web\n-01")]
    [Arguments("deploy@-oProxyCommand=x")]
    [Arguments("deploy@web-01/path")]
    [Arguments("ssh://web-01")]
    [Arguments("deploy@.")]
    [Arguments("deploy@web-01..")]
    [Arguments("deploy@192.0.2.256.")]
    [Arguments("deploy@*.example.com")]
    [Arguments("deploy@web..example")]
    [Arguments("deploy@192.0.2")]
    [Arguments("deploy@192.0.2.256")]
    [Arguments("deploy@192.0.2.07")]
    [Arguments("deploy@192.0.2.7.1")]
    [Arguments("deploy@42")]
    [Arguments("deploy@1::2::3")]
    [Arguments("deploy@web-01:22:22")]
    [Arguments("deploy@[web-01]")]
    [Arguments("deploy@[192.0.2.7]:22")]
    [Arguments("deploy@[::1")]
    [Arguments("deploy@::1]")]
    [Arguments("deploy@[[::1]]")]
    [Arguments("deploy@[::1]2222")]
    [Arguments("deploy@[::1%]")]
    [Arguments("deploy@[::1%a b]")]
    public async Task Parse_AHostThatCannotBeRight_IsRefused(string text)
    {
        await Assert.That(HostAddress.Parse(text, out _)).IsEqualTo(AddressProblem.InvalidHost);
    }

    [Test]
    [Arguments("deploy@web-01:")]
    [Arguments("deploy@web-01:0")]
    [Arguments("deploy@web-01:65536")]
    [Arguments("deploy@web-01:99999999999")]
    [Arguments("deploy@web-01:ssh")]
    [Arguments("deploy@web-01:-1")]
    [Arguments("deploy@web-01:+22")]
    [Arguments("deploy@web-01: 22")]
    [Arguments("deploy@web-01:٢٢")]
    [Arguments("deploy@[::1]:")]
    [Arguments("web-01:0")]
    public async Task Parse_APortThatCannotBeRight_IsRefused(string text)
    {
        await Assert.That(HostAddress.Parse(text, out _)).IsEqualTo(AddressProblem.InvalidPort);
    }

    [Test]
    [Arguments("@web-01")]
    [Arguments("ssh://deploy@web-01")]
    [Arguments("two words@web-01")]
    [Arguments("tab\there@web-01")]
    [Arguments("nul\0@web-01")]
    public async Task Parse_AUsernameThatCannotBeRight_IsRefused(string text)
    {
        await Assert.That(HostAddress.Parse(text, out _)).IsEqualTo(AddressProblem.InvalidUsername);
    }

    [Test]
    public async Task Parse_AVeryLongText_IsRefused()
    {
        await Assert.That(HostAddress.Parse($"{new string('a', 600)}@web-01", out _)).IsEqualTo(AddressProblem.InvalidUsername);
        await Assert.That(HostAddress.Parse($"deploy@{new string('a', 100_000)}", out _)).IsEqualTo(AddressProblem.InvalidHost);
    }
}
