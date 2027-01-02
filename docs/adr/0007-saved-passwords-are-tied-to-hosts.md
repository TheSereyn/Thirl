# Saved passwords are tied to hosts

The vault remembers, with each saved password, the hosts (address and port) that it may be sent to. The library is a plain file ([ADR 0004](0004-library-is-not-encrypted.md)), so a connection in it can point to another host after a typing mistake or a change made outside Thirl. Before a saved password goes to a host that is not on its list, Thirl asks the user once. Saving a new password for a connection allows its host. Choosing one that is saved already does not, and neither does changing the address of a connection: Thirl asks at the next sign-in.

The user can also type the password of the host instead. Agreeing puts the host on the list, so the question comes once for each host.

The page explains the question, and a window of the system then asks for the answer. The main process opens that window, and takes the name of the host from the engine. So an interface that was taken over cannot send a saved password to a host of its choice. That is why no other action in the page allows a host for a password that is saved already.

Several hosts can share a password, and often check it against the same account. So when a host refuses one, or hangs up as soon as it has it, Thirl marks it in the vault. It then asks before it sends the password to any host, until the user says that it is right. Many sessions can also connect at the same time. Until a host has accepted the password within the last minute, only one session at a time tries it, and the others wait for the answer.

Some hosts ask for a password and then for a code, and only then say no. Either can be wrong, and Thirl cannot tell which. It then marks the password as well, because a question too many costs less than a locked account. The other sessions do not wait while the user looks for the code.

After a refusal, the user can type the right password and let it take the place of the saved one. The vault changes only once the host has accepted it. The change counts for every host that uses the saved password, or the user gives this host a saved password of its own. It takes the refusal away, and allows no new hosts. The same goes for a password that is replaced in the settings. No host has accepted that one yet, so only one session at a time tries it.

The cost is that the vault holds a list of hosts, that its format has to carry it, that the user confirms each new host once, also after choosing the password for it, and that one host with another password makes Thirl ask for all the hosts that share it.

## Consequences

- The vault never deletes a saved password because no connection uses it. A lost or damaged library would otherwise empty the vault. The user deletes passwords, for which the settings list those that no connection uses apart, and the saved hosts that used one then ask each time.
- A connection can point to a saved password that is not in the vault. It then asks for a password, and keeps the link in case the old vault comes back.

## Considered options

- **Trust the library, and rely on the check of the host's key:** nothing extra to store, but a new host's key is easy to accept, and the trusted hosts are in a plain file too.
- **Encrypt or sign the library:** it could then not be changed without the vault, which ADR 0004 rules out.
