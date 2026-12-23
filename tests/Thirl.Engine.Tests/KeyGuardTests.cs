using System.Security.Cryptography;

namespace Thirl.Engine.Tests;

/// <summary>What this system does to protect a key. Needs one that can.</summary>
public sealed class KeyGuardTests
{
    [Test]
    public async Task TryCreate_GivesAKey_ThatStaysTheSame()
    {
        using var key = CreateKey();
        byte[] text = [1, 2, 3];
        var nonce = new byte[AesGcm.NonceByteSizes.MaxSize];
        var tag = new byte[AesGcm.TagByteSizes.MaxSize];
        var encrypted = new byte[text.Length];
        using (var cipher = key.CreateCipher())
        {
            cipher.Encrypt(nonce, text, encrypted, tag);
        }

        var decrypted = new byte[text.Length];
        using (var cipher = key.CreateCipher())
        {
            cipher.Decrypt(nonce, encrypted, tag, decrypted);
        }

        await Assert.That(decrypted).IsEquivalentTo(text);
        using var other = CreateKey();
        using var wrong = other.CreateCipher();
        await Assert.That(() => wrong.Decrypt(nonce, encrypted, tag, decrypted)).Throws<CryptographicException>();
    }

    [Test]
    public async Task Dispose_TakesTheKeyAway()
    {
        var key = CreateKey();

        key.Dispose();
        key.Dispose();

        await Assert.That(key.CreateCipher).Throws<CryptographicException>();
    }

    private static Sessions.IGuardedKey CreateKey()
    {
        var key = new KeyGuard().TryCreate();
        Skip.When(key is null, "This computer cannot protect a key.");
        return key ?? throw new InvalidOperationException("There is no key.");
    }
}
