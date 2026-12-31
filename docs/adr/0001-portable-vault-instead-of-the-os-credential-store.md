# Portable vault instead of the operating system's credential store

Thirl keeps saved passwords, private keys and passphrases in its own encrypted vault file behind a master password, not in the operating system's credential store. The vault can be copied between machines and behaves the same on Windows and on every Linux desktop, including those with no secret store. The cost is that we own the security of the file format, and that nobody can recover a forgotten master password. [The vault file](../vault-format.md) describes the format and its limits.

So far it holds passwords only. Private keys and passphrases are still to come.

## Considered options

- **Operating system credential store** (Electron's `safeStorage`): no master password and no format to maintain, but secrets are tied to one machine, and a Linux desktop without a secret store cannot save any.
