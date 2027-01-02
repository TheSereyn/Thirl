# Thirl

A terminal client that keeps many SSH, serial and Telnet sessions open in one window, organises saved hosts, and types to several sessions at once.

## Language

### Connecting

**Host**:
A remote machine or device that Thirl connects to.
_Avoid_: Server, target; also never the .NET process

**Saved host**:
An entry in the host list that says how to reach one host over SSH or Telnet, or one serial port. Its name is optional and need not be unique. A change that needs a new session applies to a running one only when the user restarts that. Deleting it leaves its running sessions as they are.
_Avoid_: Connection (its name in older decisions), profile, bookmark, saved session, trusted host

**Host list**:
All of the user's saved hosts, with their folders, tags and broadcast groups. The interface calls it "Hosts".
_Avoid_: Library (its name in older decisions), address book

**Folder**:
A place in the host list that holds saved hosts and other folders. A saved host is in one folder, or at the top level.
_Avoid_: Group

**Tag**:
A word that the user puts on saved hosts to find them across folders. A saved host can have several, and a tag exists only while a saved host uses it.
_Avoid_: Label, category

**Quick connect**:
Opening a session from a typed address or a chosen serial port, without saving a host. The session can be saved as a host afterwards.

**Trusted host**:
A host whose key the user chose to remember. Thirl blocks it when it offers another key.
_Avoid_: Known host, except for OpenSSH's `known_hosts` format

### Working

**Session**:
One live link to a host or serial port. It can start from a saved host or a quick connect, and one saved host can have several sessions.
_Avoid_: Connection, terminal, shell

**Tab**:
A place in the window for one session. One tab shows at a time.
_Avoid_: Pane, split, window

### Broadcast

**Broadcast**:
Sending what the user types in one session to every receiving session.
_Avoid_: Multi-exec, command job

**Receiving session**:
A session that currently gets the broadcast input. A session that drops stops receiving until the user adds it back.
_Avoid_: Target, member

**Broadcast group**:
A saved set of hosts that can be ticked together for a broadcast.
_Avoid_: Named group, saved group, folder

### Protecting

**Vault**:
The encrypted file with the user's saved passwords. It does not hold the host list. Thirl creates it when the user saves the first password, and it stays unlocked until Thirl closes. Private keys and their passphrases are planned for it too.
_Avoid_: Keychain, credential store

**Saved password**:
A named password in the vault that one or more saved hosts use to sign in. It holds no username, and goes only to the hosts that the user allowed for it.
_Avoid_: Credential, login, and stored password

**Key file**:
A file with the user's private key, which a saved host can use to sign in instead of a password. Thirl saves only where it is.
_Avoid_: Identity file, certificate, and key alone, which can also be the key of a host

**SSH agent**:
A program of the user that keeps private keys and signs with them, such as the one of OpenSSH, or Pageant. A saved host can use it to sign in instead of a password or a key file.
_Avoid_: Key agent, and agent forwarding, which Thirl does not do

**Passphrase**:
What opens a key file that is encrypted. It never goes to the host.
_Avoid_: Password, key password

**Master password**:
The password that unlocks the vault. It cannot be recovered.

**Older algorithms**:
The ways to protect an SSH session that are less safe than today's, such as SHA-1 and CBC. Thirl refuses them unless the user allows them for a host that has nothing newer.
_Avoid_: Legacy, weak or insecure algorithms

The next five terms belong to plans that are on hold ([ADR 0008](docs/adr/0008-the-engine-enforces-the-lock.md)). Thirl has none of them yet.

**Launch screen** (on hold):
The screen shown on startup, unless the user turned it off. Without a vault, it shows on the first run only. It offers to unlock the vault, create a new one, restore a backup, or continue without the vault.

**Lock screen** (on hold):
The password screen that hides every session while Thirl is locked. It offers to unlock the vault or continue without it, but not to create one.

**Locked** (on hold):
The state in which the vault is closed and the lock screen hides every session. The sessions keep running and are shown again after unlocking. Only an unlocked vault can be locked.

**Continue without the vault** (on hold):
Leaving a password screen without unlocking. From the lock screen it ends every session and closes their tabs, after the user confirms. Saved secrets stay unavailable until the vault is unlocked.

**Backup** (on hold):
One encrypted file that holds the host list and the vault, protected by the master password, or by a password chosen for the file when there is no vault.
_Avoid_: Export, vault copy

### Starting

**First run**:
The first time Thirl runs after a fresh install. It happens once. A startup that finds files from an earlier version or install is not a first run.
_Avoid_: First start, first launch

**Startup**:
Every time the user starts Thirl, including the first run.
_Avoid_: Run, launch

### Inside the app

**Engine**:
The part of Thirl that holds every session, the host list and the vault, separate from the interface.
_Avoid_: Host, sidecar, backend
