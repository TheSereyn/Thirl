# The host list is not encrypted

Saved hosts, with their names, addresses, usernames and notes, are kept in a plain file, `hosts.json`. Only secrets go in the vault. This keeps the vault optional: someone who signs in with an agent or a key file, or who uses only serial and Telnet, can save hosts without a master password. The cost is that anyone who can read the user's files, or who continues without the vault, can see the list of hosts.

## Considered options

- **Encrypt the host list with the vault's key**: hides the list of hosts, but nobody could save a host without a vault, or browse the list without unlocking it.
