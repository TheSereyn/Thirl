using Renci.SshNet;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>
/// What Thirl offers a host, best first. The older ones only come after those, and only when the user allowed them for
/// the host. Anything else that SSH.NET knows is removed, such as host certificates, which Thirl cannot check.
/// </summary>
internal static class Algorithms
{
    /// <summary>A signature with an RSA key and SHA-1. Also the name of every RSA key.</summary>
    public const string RsaWithSha1 = "ssh-rsa";

    /// <summary>Each combines a post-quantum method with a classical one, so it is as safe as the better of the two.</summary>
    private static readonly string[] _postQuantum =
    [
        "mlkem768x25519-sha256",
        "sntrup761x25519-sha512",
        "sntrup761x25519-sha512@openssh.com",
    ];

    private static readonly string[] _classical =
    [
        "curve25519-sha256",
        "curve25519-sha256@libssh.org",
        "ecdh-sha2-nistp256",
        "ecdh-sha2-nistp384",
        "ecdh-sha2-nistp521",
        "diffie-hellman-group-exchange-sha256",
        "diffie-hellman-group16-sha512",
        "diffie-hellman-group18-sha512",
        "diffie-hellman-group14-sha256",
    ];

    private static readonly string[] _hostKeys =
    [
        "ssh-ed25519",
        "ecdsa-sha2-nistp256",
        "ecdsa-sha2-nistp384",
        "ecdsa-sha2-nistp521",
        "rsa-sha2-512",
        "rsa-sha2-256",
    ];

    private static readonly string[] _ciphers =
    [
        "aes256-gcm@openssh.com",
        "aes128-gcm@openssh.com",
        "chacha20-poly1305@openssh.com",
        "aes256-ctr",
        "aes192-ctr",
        "aes128-ctr",
    ];

    private static readonly string[] _macs =
    [
        "hmac-sha2-256-etm@openssh.com",
        "hmac-sha2-512-etm@openssh.com",
        "hmac-sha2-256",
        "hmac-sha2-512",
    ];

    private static readonly string[] _compressions = ["none"];

    /// <summary>They use SHA-1, and the last one a group of 1024 bits, which a state can break.</summary>
    private static readonly string[] _olderKeyExchanges =
    [
        "diffie-hellman-group-exchange-sha1",
        "diffie-hellman-group14-sha1",
        "diffie-hellman-group1-sha1",
    ];

    /// <summary>The usual RSA key of a host, but signed with SHA-1.</summary>
    private static readonly string[] _olderHostKeys = [RsaWithSha1];

    /// <summary>In CBC mode, in which an attacker on the way can learn some of what was sent.</summary>
    private static readonly string[] _olderCiphers =
    [
        "aes256-cbc",
        "aes192-cbc",
        "aes128-cbc",
        "3des-cbc",
    ];

    private static readonly string[] _olderMacs =
    [
        "hmac-sha1-etm@openssh.com",
        "hmac-sha1",
    ];

    private static readonly HashSet<string> _older = [.. _olderKeyExchanges, .. _olderHostKeys, .. _olderCiphers, .. _olderMacs];

    /// <param name="connection">The connection that is about to be made.</param>
    /// <param name="preferredKeyTypes">The types of host key to offer before the others, as a key names its type. Also before better ones of another type, because the host would then show a key that the user does not trust yet.</param>
    /// <param name="allowsOlder">Whether to offer the older ones as well. The two sides use one only where they share nothing better, or for a key that the user trusts already.</param>
    public static void Restrict(ConnectionInfo connection, IReadOnlyList<string> preferredKeyTypes, bool allowsOlder)
    {
        connection.HostKeyAlgorithms[RsaWithSha1] = Sha1RsaSignature.HostAlgorithmOf;
        string[] hostKeys = [.. _hostKeys, .. Older(_olderHostKeys)];
        Keep(connection.KeyExchangeAlgorithms, [.. _postQuantum, .. _classical, .. Older(_olderKeyExchanges)]);
        Keep(connection.HostKeyAlgorithms, [.. hostKeys.OrderByDescending(name => preferredKeyTypes.Contains(KeyTypeOf(name)))]);
        Keep(connection.Encryptions, [.. _ciphers, .. Older(_olderCiphers)]);
        Keep(connection.HmacAlgorithms, [.. _macs, .. Older(_olderMacs)]);
        Keep(connection.CompressionAlgorithms, _compressions);

        string[] Older(string[] names)
        {
            return allowsOlder ? names : [];
        }
    }

    /// <summary>The method that the two sides agreed on.</summary>
    public static KeyExchange KeyExchangeOf(ConnectionInfo connection)
    {
        var name = connection.CurrentKeyExchangeAlgorithm ?? throw new InvalidOperationException("The connection has no key exchange yet.");
        return new KeyExchange(name, _postQuantum.Contains(name));
    }

    /// <summary>The older algorithms among those that the two sides agreed on. Empty when there are none.</summary>
    public static IReadOnlyList<string> OlderOnesOf(ConnectionInfo connection)
    {
        string?[] agreed =
        [
            connection.CurrentKeyExchangeAlgorithm,
            connection.CurrentHostKeyAlgorithm,
            connection.CurrentClientEncryption,
            connection.CurrentServerEncryption,

            // Without a value for a cipher that needs no message check.
            connection.CurrentClientHmacAlgorithm,
            connection.CurrentServerHmacAlgorithm,
        ];
        return [.. agreed.OfType<string>().Where(_older.Contains).Distinct()];
    }

    /// <summary>An RSA key has one type, and several algorithms that sign with it.</summary>
    private static string KeyTypeOf(string algorithm)
    {
        return algorithm.StartsWith("rsa-", StringComparison.Ordinal) ? RsaWithSha1 : algorithm;
    }

    /// <summary>Leaves only the named algorithms, in this order.</summary>
    private static void Keep<T>(IOrderedDictionary<string, T> offered, string[] names)
    {
        var kept = names.Select(name => (name, algorithm: offered[name])).ToList();
        offered.Clear();
        foreach (var (name, algorithm) in kept)
        {
            offered.Add(name, algorithm);
        }
    }
}
