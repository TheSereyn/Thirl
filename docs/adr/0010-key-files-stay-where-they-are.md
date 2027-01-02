# Key files stay where they are, and the page cannot name one

A saved SSH host can sign in with a private key in a file instead of a password. Thirl saves only the path, in `hosts.json`, and never the key or its passphrase. It reads the file when the host asks for a key, in each connection anew, so a key that the user replaces or removes counts at once.

- **The user chooses the file in a window of the system.** The page shows the path but cannot type one. The main process accepts only paths that the user chose since Thirl started, or that a saved host has already. A page that was taken over can therefore not make the engine open any file it likes, nor ask whether one exists.
- **What such a page can still do:** sign in to a host of its choice with a key that Thirl knows and that has no passphrase. That host learns which public key the user has. It does not learn the private key, and cannot use the signature elsewhere, because SSH ties each one to the connection that it was made for. This is why there is no question before a key goes to a new host, as there is for a saved password ([ADR 0007](0007-saved-passwords-are-tied-to-hosts.md)).
- **Someone who changes `hosts.json`** can point a host at another file. The engine reads at most 64 KB of it, gives up after a time limit, and sends none of it to the page, to a log or to the host. All that the host can get is a signature, if the file is a key.
- **On Windows, no file on another computer.** Opening a path such as `\\server\share\key` makes Windows sign in to that server, which tells it enough to guess the user's password. A path from a changed `hosts.json` could do that without a click. A drive letter for such a share still works, because the user set that up.
- **The passphrase is kept as a typed password is** ([ADR 0006](0006-passwords-kept-in-memory-to-reconnect.md)): encrypted in the engine's memory, for the session only, to sign in again after a drop, and not at all when the user switched that off. It never goes to the host.
- **A key first, and then whatever the host asks for.** When the key does not do, Thirl says why and asks for the password or the answers that the host accepts. Such a password is not offered to be saved, because a saved host has a key file or a saved password, and not both.
- **SHA-1 only as a last resort.** An RSA key signs with SHA-1 only for a host that is allowed older algorithms ([ADR 0009](0009-older-algorithms-are-a-choice-per-host.md)) and that refused the newer ways. The session then names `ssh-rsa`. BouncyCastle makes that signature, because Fedora's OpenSSL refuses to.

## Consequences

- SSH.NET reads the formats of OpenSSH and PuTTY, and takes the passphrase only as a string. That copy, and the key itself, stay in the engine's memory until .NET reuses it. Thirl overwrites only its own copy of the file. [ADR 0006](0006-passwords-kept-in-memory-to-reconnect.md) names what guards the engine's memory.
- SSH.NET does not tell a wrong passphrase from a damaged file, so Thirl asks again and mentions both.
- The file decides how much work its passphrase takes, and Thirl does not limit that. A hostile file can keep the engine busy, but the user has to choose it, or somebody has to change `hosts.json`.
- An earlier Thirl takes a `hosts.json` with a key file for damaged, as it does with the setting of ADR 0009. The file has the new member only for hosts that use it.
- Another computer that gets the same `hosts.json` may not have the file. Thirl then says that it could not find it.

## Considered options

- **Copy the key into the vault:** it would travel with the saved passwords, but there would be a second copy of a secret that the user looks after elsewhere. It stays possible for later.
- **Save the passphrase in the vault:** nothing to type after a start. Left for later, as its own decision.
- **Let the user type the path:** easier for some, but then the page can name any file.
