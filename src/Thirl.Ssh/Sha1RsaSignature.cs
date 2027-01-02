using System.Diagnostics.CodeAnalysis;
using Org.BouncyCastle.Crypto.Digests;
using Org.BouncyCastle.Crypto.Parameters;
using Org.BouncyCastle.Crypto.Signers;
using Renci.SshNet.Security;
using Renci.SshNet.Security.Cryptography;
using BigInteger = Org.BouncyCastle.Math.BigInteger;

namespace Thirl.Ssh;

/// <summary>
/// An RSA signature with SHA-1, as older hosts make and check it. SSH.NET leaves these to OpenSSL on Linux, and Fedora's OpenSSL
/// refuses every one of them. This does not ask the system, so that a host for which the user allowed older algorithms
/// works everywhere, and the user need not weaken the whole computer.
/// </summary>
internal sealed class Sha1RsaSignature(RsaKey key) : DigitalSignature
{
    /// <summary>What checks the signature of a host with the key that it sent.</summary>
    [SuppressMessage("Reliability", "CA2000", Justification = "The algorithm keeps the key for the whole connection, as those of SSH.NET do.")]
    public static KeyHostAlgorithm HostAlgorithmOf(byte[] data)
    {
        var key = new RsaKey(new SshKeyData(data));
        return new KeyHostAlgorithm(Algorithms.RsaWithSha1, key, new Sha1RsaSignature(key));
    }

    /// <summary>It was used to sign.</summary>
    public bool HasSigned { get; private set; }

    public override bool Verify(byte[] input, byte[] signature)
    {
        ArgumentNullException.ThrowIfNull(input);
        ArgumentNullException.ThrowIfNull(signature);
        var length = (key.KeyLength + 7) / 8;
        if (signature.Length > length)
        {
            return false;
        }

        // A host can leave out zeros at the start.
        var padded = new byte[length];
        signature.CopyTo(padded, length - signature.Length);

        var signer = new RsaDigestSigner(new Sha1Digest());
        signer.Init(forSigning: false, new RsaKeyParameters(isPrivate: false, NumberOf(key.Modulus), NumberOf(key.Exponent)));
        signer.BlockUpdate(input, 0, input.Length);
        return signer.VerifySignature(padded);
    }

    public override byte[] Sign(byte[] input)
    {
        ArgumentNullException.ThrowIfNull(input);
        var signer = new RsaDigestSigner(new Sha1Digest());
        signer.Init(
            forSigning: true,
            new RsaPrivateCrtKeyParameters(
                NumberOf(key.Modulus),
                NumberOf(key.Exponent),
                NumberOf(key.D),
                NumberOf(key.P),
                NumberOf(key.Q),
                NumberOf(key.DP),
                NumberOf(key.DQ),
                NumberOf(key.InverseQ)));
        signer.BlockUpdate(input, 0, input.Length);
        HasSigned = true;
        return signer.GenerateSignature();
    }

    private static BigInteger NumberOf(System.Numerics.BigInteger number)
    {
        return new BigInteger(1, number.ToByteArray(isUnsigned: true, isBigEndian: true));
    }
}
