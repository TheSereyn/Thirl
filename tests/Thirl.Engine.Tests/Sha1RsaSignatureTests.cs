using System.Text;
using Thirl.Ssh;

namespace Thirl.Engine.Tests;

/// <summary>Signatures that OpenSSL made over the text "switch-1" with one RSA key.</summary>
public sealed class Sha1RsaSignatureTests
{
    private const string Text = "switch-1";
    private const string Key = "AAAAB3NzaC1yc2EAAAADAQABAAAAgQC0vCgsSWegSlYKll8sNShdb+4I7FJlXh5StvXkBHHijfsSyM/4cRPImaEElk60+rVHq9xlF3/rhEm9Jv3PXFWTuKcrdypStJJyHSCiA1mD2hX3hLK1w18mfiZqVIblskT3Vm0VokEJlEAehLNZYUxKBjmf8K5kFf/6d3OqMTW6LQ==";
    private const string WithSha1 = "fs9bN9ICiQGfWKctkO+uR+KEGzIRlcrRWck0b7+ChTy/L2ZT7MQk6MDxzMIcnU8oqyg/+J+9KfhKCbaWuLjCOdwSPUlJ2Lj0VEt41/0WQh//gxjsUejJestnC0dqj26DCJm6nr7f+J5XxbTe6S919FI88ausAjA0CdyqiEOkMmg=";
    private const string WithSha256 = "sbuSIpi8M3VZFAetfVhhdQT8wCSi3jdthTaYXQFX4aLZVrHyOSNM7OcoO2dgNT4nfYXfqhuB8rVy4bh7PG5bBqF6N32OKcomQ5ZZ8JyovxMWtcaJh0X3LQyd6yBDKGYOr/sXNPkSCXdZBYJTmmF3zMxGM2UEEvLtlogl5mzGZPc=";

    [Test]
    public async Task Verify_OfTheRightSignature_IsTrue()
    {
        await Assert.That(Verify(Text, Convert.FromBase64String(WithSha1))).IsTrue();
    }

    [Test]
    public async Task Verify_OfAnythingElse_IsFalse()
    {
        var right = Convert.FromBase64String(WithSha1);

        await Assert.That(Verify("switch-2", right)).IsFalse();
        await Assert.That(Verify(Text, Convert.FromBase64String(WithSha256))).IsFalse();
        await Assert.That(Verify(Text, [.. right[..^1], (byte)(right[^1] ^ 1)])).IsFalse();
        await Assert.That(Verify(Text, [0, .. right])).IsFalse();
        await Assert.That(Verify(Text, right[..^1])).IsFalse();
        await Assert.That(Verify(Text, [])).IsFalse();
        await Assert.That(Verify(Text, [.. Enumerable.Repeat((byte)0xff, right.Length)])).IsFalse();
    }

    private static bool Verify(string text, byte[] signature)
    {
        return Sha1RsaSignature.HostAlgorithmOf(Convert.FromBase64String(Key)).DigitalSignature.Verify(Encoding.ASCII.GetBytes(text), signature);
    }
}
