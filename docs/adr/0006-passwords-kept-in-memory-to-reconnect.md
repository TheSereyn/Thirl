# Passwords kept in memory to reconnect

When a session drops, it signs in again with the password that worked, so that a network failure does not ask for a password in every tab. In stage 1 the engine forgot a password as soon as it was sent. Now it keeps one, encrypted from the moment it is typed, until the session ends, in the engine's memory only. It never goes back to the interface, to a log or to the disk.

- **Encryption:** AES-256-GCM, with a random key for each password. On Linux the key is in memory from `memfd_secret`, which is never swapped and which the kernel maps for the engine alone. On Windows it is encrypted by `CryptProtectMemory`, for the engine's process alone.
- **No protection, no password:** if the system refuses either call, the password is not kept and the tab asks after a drop. It never falls back to plain text.
- **Forgotten** when the session ends, the user stops the retries, the retries give up, or the host refuses it. Also when "Keep passwords in memory to reconnect" is switched off, for every session at once. While the settings cannot be read, none is kept, because the user can have switched it off.
- **Offered once for each drop,** and only to a host with the key that was accepted for the session. If the connection fails before the host answers, it is forgotten and the next attempt asks the user. Repeated tries with an old password can lock an account.
- **Never for changed details:** a kept password belongs to one session, whose address and username do not change. When the user edits a saved host, its open session goes on with the earlier details, also after a drop, until the user restarts it. That starts a new session, which signs in from the beginning.
- **Answers to a host's own questions are not kept,** because they are often one-time codes. A host that asks for the password that way asks again after a drop.
- **Reading the engine from outside:** on Linux the engine marks itself as not dumpable, which stops core dumps and other programs of the user. Windows has no such mark. On both, a packaged Thirl starts it with .NET's diagnostics and crash dumps switched off, through environment variables, because .NET has no other switch for them.
- **Only typed passwords:** a session that signed in with a saved password takes it from the vault again after a drop, and keeps no copy here ([ADR 0007](0007-saved-passwords-are-tied-to-hosts.md)).
- **The passphrase of a key file** is kept in the same way and under the same rules, to open the key again after a drop. A wrong one is forgotten when it does not open the file ([ADR 0010](0010-key-files-stay-where-they-are.md)).
- **A password to save waits here too:** when the user ticks "Save password" at a sign-in, the engine keeps a second copy, encrypted in the same way, also when the setting is off. This also holds for the answer to a question that plainly asks for the password. It goes when the host refuses it or asks for a new one, when the user types another one, when it is saved or cannot be, when the user decides not to save it, or when the session ends. Thirl opens the vault only after the host accepted the password, so that a wrong one is never saved.
- **While Thirl is locked** (a plan that is on hold, so nothing locks yet), they stay in memory, encrypted, but nothing uses them until the user unlocks. Forgetting them would make every such session ask again after the computer slept. Continuing without the vault forgets them ([ADR 0008](0008-the-engine-enforces-the-lock.md)).

## Limits

The password can be read for a moment when it is typed and when it is sent. The browser engine, .NET and SSH.NET make short-lived copies then that Thirl cannot overwrite, and so does the cipher of its key. SSH.NET sends a password and waits for the host's verdict in one call, so the buffer is overwritten only after that. A second Thirl that runs at the same time forgets its passwords when it needs one or its sessions end, not at the moment that the first switches this off. It does not offer them.

An administrator, or malware that controls the user's account, can still get at it. This protects against memory dumps, swap files and casual reading, not against a computer that is already taken over.

## Considered options

- **Always asking:** nothing to protect, but after a network failure every tab waits for the user. It is still there, as the setting switched off.
- **The vault** ([ADR 0001](0001-portable-vault-instead-of-the-os-credential-store.md)): meant for passwords that the user chooses to save. These were only typed, and must not reach the disk.
