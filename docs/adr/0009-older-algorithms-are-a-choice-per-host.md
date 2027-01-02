# Older algorithms are a choice per host, and newer ones stay first

A saved SSH host can have the setting "Allow older algorithms", which [ADR 0002](0002-ssh-net-for-legacy-device-support.md) promised. With it, Thirl also offers SHA-1 key exchange, RSA host keys signed with SHA-1, AES and 3DES in CBC mode, and HMAC-SHA-1. They come after the newer ones in every list. In SSH the client's order decides, so an older one is used only where the host has nothing newer. The one exception is a host key that the user trusts already, as explained below. The session then names each one that it relies on. Every other host keeps refusing them.

The setting is in `hosts.json` and the page can change it. That is acceptable for these reasons:

- The host still has to prove its key, and a saved password still goes only to the hosts that are allowed for it ([ADR 0007](0007-saved-passwords-are-tied-to-hosts.md)).
- The host signs the lists that both sides sent. Somebody on the way who takes the newer algorithms out of them breaks that signature. To get past it, they would have to forge the signature or break the key exchange while the connection is being made.
- So whoever turns the setting on without the user's knowledge gains only what an attacker on the way could break anyway, on a network that they control as well.

Most people meet the setting when a connection fails. Thirl then names the older algorithms that the host needs, with the same warning as in the form, and the user can allow them there. For a saved host this turns on its setting. For an address that is not saved, it counts for that session only.

## Consequences

- SSH.NET tells only the first algorithm that the two sides do not share. To name them all, and to offer nothing when allowing them would not help, Thirl connects a second time after such a failure. That connection offers the older ones too, and refuses whatever key the host shows, so it ends before anything is signed in or sent.
- Somebody on the way can make a host look older than it is, and so make Thirl offer this. A user who agrees gains them nothing, because of the signature above, unless the user also accepts a key that is not the host's.
- .NET uses the system's OpenSSL on Linux, and Fedora's refuses every signature with SHA-1. Thirl therefore checks these signatures with BouncyCastle, which it has already for the vault. The user need not weaken the whole computer for one old switch. Only the hosts with the setting get that check.
- Thirl asks first for the type of key that it trusts for a host, also when that is an RSA key that the host can only sign with SHA-1 and the host has a newer key of another type. The host would otherwise show a key that looks changed, and the user would learn to accept that.
- An earlier Thirl takes a `hosts.json` with a member that it does not know for damaged. So the file has this one only for the hosts that use it. Someone who goes back to an earlier Thirl after using the setting sees an empty list with a warning, and the file stays as it is.
- SSH.NET has no `ssh-dss` host keys, so a host with only those stays out of reach.

## Considered options

- **Offer them to every host, after the newer ones:** nothing to set, but Thirl would use less safe ones for hosts that the user never thought about.
- **One setting for the whole app:** a single old switch would lower the bar for every host.
- **Ask in a window of the system, as for a saved password:** the page cannot answer that one. Here it would cost a question for each old device, and protect only against somebody who controls both the page and the network.
