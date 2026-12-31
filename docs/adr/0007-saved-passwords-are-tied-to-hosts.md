# Saved passwords are tied to hosts

The vault remembers, with each saved password, the hosts (address and port) that it may be sent to. The library is a plain file ([ADR 0004](0004-library-is-not-encrypted.md)), so a connection in it can point to another host after a typing mistake or a change made outside Thirl. Before a saved password goes to a host that is not on its list, Thirl asks the user once. Choosing or saving a password for a connection, or changing the connection's host in Thirl while the vault is unlocked, allows that host.

The question is still to come (#108). Until then, Thirl does not send a saved password to such a host. It says so, and the user types the password.

The cost is that the vault holds a list of hosts, that its format has to carry it, and that the user sees a question after changing a host while the vault is closed.

## Consequences

- The vault never deletes a saved password because no connection uses it. A lost or damaged library would otherwise empty the vault. The user deletes passwords.
- A connection can point to a saved password that is not in the vault. It then asks for a password, and keeps the link in case the old vault comes back.

## Considered options

- **Trust the library, and rely on the check of the host's key:** nothing extra to store, but a new host's key is easy to accept, and the trusted hosts are in a plain file too.
- **Encrypt or sign the library:** it could then not be changed without the vault, which ADR 0004 rules out.
