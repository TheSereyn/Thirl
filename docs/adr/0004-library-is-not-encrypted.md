# The host list is not encrypted

Saved hosts, with their names, addresses, usernames and notes, are kept in a plain file, `hosts.json`. Only secrets go in the vault. This keeps the vault optional: someone who signs in with an agent or a key file, or who uses only serial and Telnet, can save hosts without a master password. The cost is that anyone who can read the user's files, or who continues without the vault, can see the list of hosts.

## No password in an address

A username in SSH can have a colon, and people type `user:password@host`. So a saved host may not have a colon in its username. The engine refuses it, whether the host is added, changed or saved from a session. A session opened with such an address still works, because nothing is saved. Some console servers do take a username such as `admin:port2`. That is not a password, but Thirl cannot tell, so such a host can be reached and not saved.

An earlier Thirl did save such an address. On the next start the engine takes the colon and what follows it out of the username, writes the file again, and the host list says which hosts that was. The host stays. If the file cannot be saved, the list works without the password, and says that the file still has it. This was chosen over keeping the address and asking the user to correct it, because the password would stay in the file until they did. The copy that is kept of a damaged file loses it too, as far as an address can still be recognised there. A copy that an earlier Thirl made is not touched.

## Considered options

- **Encrypt the host list with the vault's key**: hides the list of hosts, but nobody could save a host without a vault, or browse the list without unlocking it.
