using Renci.SshNet;
using Thirl.Sessions;

namespace Thirl.Ssh;

/// <summary>
/// What Thirl offers a host, best first. Anything else that SSH.NET knows is removed: SHA-1, CBC
/// ciphers and other legacy algorithms, and host certificates, which Thirl cannot check.
/// </summary>
internal static class Algorithms
{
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

    /// <param name="connection">The connection that is about to be made.</param>
    /// <param name="preferredKeyTypes">The types of host key to offer before the others, as a key names its type.</param>
    public static void Restrict(ConnectionInfo connection, IReadOnlyList<string> preferredKeyTypes)
    {
        Keep(connection.KeyExchangeAlgorithms, [.. _postQuantum, .. _classical]);
        Keep(connection.HostKeyAlgorithms, [.. _hostKeys.OrderByDescending(name => preferredKeyTypes.Contains(KeyTypeOf(name)))]);
        Keep(connection.Encryptions, _ciphers);
        Keep(connection.HmacAlgorithms, _macs);
        Keep(connection.CompressionAlgorithms, _compressions);
    }

    /// <summary>The method that the two sides agreed on.</summary>
    public static KeyExchange KeyExchangeOf(ConnectionInfo connection)
    {
        var name = connection.CurrentKeyExchangeAlgorithm ?? throw new InvalidOperationException("The connection has no key exchange yet.");
        return new KeyExchange(name, _postQuantum.Contains(name));
    }

    /// <summary>An RSA key has one type, and several algorithms that sign with it.</summary>
    private static string KeyTypeOf(string algorithm)
    {
        return algorithm.StartsWith("rsa-", StringComparison.Ordinal) ? "ssh-rsa" : algorithm;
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
