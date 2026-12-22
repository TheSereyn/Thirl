# The library is not encrypted

Saved connections, with their names, addresses and usernames, are kept in a plain database. Only secrets go in the vault. This keeps the vault optional: someone who signs in with an agent or a key file, or who uses only serial and Telnet, can save connections without a master password. The cost is that anyone who can read the user's files, or who continues without the vault, can see the list of hosts.

## Considered options

- **Encrypt the library with the vault's key**: hides the list of hosts, but nobody could save a connection without a vault, or browse the library without unlocking it.
