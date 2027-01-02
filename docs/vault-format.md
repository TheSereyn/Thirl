# The vault file

The vault holds the user's saved passwords. It is one encrypted file, `vault`, in Thirl's data folder, behind a master password that nobody can recover ([ADR 0001](adr/0001-portable-vault-instead-of-the-os-credential-store.md)). It can be copied to another computer and opened there. This page says how the file is made, what protects it, and what does not.

## Layout of version 1

Numbers are unsigned and big-endian.

| At | Bytes | What |
|---|---|---|
| 0 | 8 | `THIRLVLT` in ASCII |
| 8 | 2 | Version, 1 |
| 10 | 4 | Argon2id: memory in KiB |
| 14 | 4 | Argon2id: passes |
| 18 | 4 | Argon2id: lanes |
| 22 | 16 | Argon2id: salt |
| 38 | 12 | Nonce for the vault key |
| 50 | 32 | The vault key, encrypted |
| 82 | 16 | Its tag |
| 98 | 12 | Nonce for the contents |
| 110 | n | The contents, encrypted |
| 110 + n | 16 | Their tag |

## How it is made

1. **The master password** has at least 12 characters. It is put in Unicode's form NFC and then in UTF-8, so that the same characters give the same bytes on other systems, except for characters that are newer than the Unicode version of one of them. The 12 are code points after NFC. It has at most 1,024 UTF-16 units, no space is taken off, and text that is not valid Unicode is refused.
2. **Argon2id** (RFC 9106, version 1.3) makes a key of 32 bytes from that and the salt, without a secret or associated data. New vaults use 256 MiB, 3 passes and 4 lanes. The salt is random, and new for each master password.
3. **The vault key** is 32 random bytes. AES-256-GCM encrypts it with the key from step 2. The associated data are bytes 0 to 37: everything before the nonce.
4. **The contents** are encrypted with the vault key, also by AES-256-GCM. The associated data are bytes 0 to 97: the whole header, with the encrypted vault key.

Every encryption gets a new random nonce of 12 bytes, and all tags have 16 bytes. Saving a password encrypts the contents again with a new nonce, and leaves the header as it is. With one vault key there may be 2³² of those, in all copies of the file together. That is far more than a person makes.

A new master password gets a new salt **and a new vault key**, and the contents are encrypted again. Otherwise somebody with an old copy of the file and the old master password could read every later version. The contents are small, so this costs nothing that a user notices. The current master password is always asked for first and checked against the file. An older copy of the file still opens with the older master password, so somebody who fears that both leaked has to change the saved passwords themselves.

AES-GCM is that of .NET, and Argon2id is that of BouncyCastle, which SSH.NET brings along.

## The contents

JSON in UTF-8, followed by spaces up to a multiple of 4,096 bytes, so that the size of the file does not tell how long a password is.

```json
{
  "passwords": [
    {
      "id": "0f3a…",
      "name": "admin@switch-1.example.com",
      "password": "c2VjcmV0",
      "hosts": ["switch-1.example.com:22"],
      "refused": true
    }
  ]
}
```

- **id:** random. `hosts.json` refers to a password by this, and holds nothing else about it.
- **name:** 1 to 600 characters, with no control characters. No two are the same, also not when only capitals differ.
- **password:** its UTF-8 bytes in base64, 1 to 16,384 of them. Base64 needs no escapes, so no JSON code makes a copy to undo them.
- **hosts:** where the password may be sent ([ADR 0007](adr/0007-saved-passwords-are-tied-to-hosts.md)). `hosts.json` is a plain file, so a change there must not lead a password to another host. Each is the host as Thirl connects to it, in lower case and with an IPv6 address in brackets, then a colon and the port, which is always there. They are compared byte for byte.
- **refused:** `true` once a host refused the password, until the user says that it is right or puts another one in its place. Thirl then asks before it sends it anywhere. This member is left out otherwise, and `false` is not valid.

An unknown, missing or repeated member, an id or a name that occurs twice, or a value that is not as above makes the file damaged. Before Thirl writes a file, it reads the new bytes in the same way, so it never saves a vault that it would refuse to open.

A host gets on the list in two ways. The user saves a new password for it, or agrees in a window of the system when Thirl asks whether to send the password there. Choosing a saved password for a host, or changing the address of a host, does not count. Otherwise somebody who changed `hosts.json`, or took over the interface, could send the password to another host.

## Reading it

The file is untrusted until both tags are checked. In this order:

1. A file of more than 16 MiB, or one that does not start with `THIRLVLT` and a version from 1, is **damaged**.
2. A version above 1 is **from a newer Thirl**. One of version 1 that is too short is **damaged**.
3. The settings of Argon2id must be from 64 MiB, 3 passes and 4 lanes up to 1 GiB, 8 passes and 8 lanes. Otherwise the file is **damaged**. They are compared before they are used. The lower limits stop a weaker setting, and the upper ones stop a changed file from using up the computer. Thirl runs Argon2id once at a time, and refuses a second request in the meantime. If there is not enough memory, it says so, and not that the master password is wrong.
4. If the vault key does not decrypt, the **master password is wrong or the header was changed**. These cannot be told apart, and Thirl says both.
5. If the contents do not decrypt, or are not as above, the file is **damaged**.

Thirl never writes over a file that it could not read. It also refuses to create a vault when there is a file already.

## Writing it

Thirl holds a lock on `vault.lock` while it reads, changes and writes. The new file is written beside the old one, flushed to disk, and then takes its name. So a full disk or a crash leaves the old file or the new one, and two copies of Thirl on one computer do not undo each other's changes. The lock does not reach other computers, so with a synchronised folder the last one to write wins. Only the user can read the file.

Every change starts from the file as it is under the lock, and never from what Thirl remembers. While the vault is open, Thirl remembers bytes 0 to 97. If those of the file are different, another copy changed the master password or the file was replaced. Thirl then drops its key, writes nothing, and asks for the master password again. Argon2id is slow, so it runs before the lock is taken. The file is then compared again under the lock.

## In memory

- Only the engine opens the vault. The interface sends the master password and new passwords to it once, and never gets a password back.
- **The vault key** stays in memory until Thirl closes, in the way that [ADR 0006](adr/0006-passwords-kept-in-memory-to-reconnect.md) describes for its keys. If the computer cannot protect it, Thirl does not open the vault.
- **The contents** are decrypted from the file for each use, into memory that does not move and that is overwritten right after. Only the password that is needed leaves it. The buffers have their full size from the start, and a password never becomes a .NET string there.
- The key that Argon2id makes, and the bytes of the master password, are overwritten as soon as the vault key is there. The working memory of Argon2id is ordinary memory, which can reach a swap file. It holds nothing of the vault.
- The strings that carry a typed password through the interface, .NET and SSH.NET cannot be overwritten, as ADR 0006 says.

## What it protects against

- **Somebody who gets the file,** from a backup, a lost disk or a synchronised folder, has to guess the master password, and each guess costs 256 MiB and the time of Argon2id.
- **Somebody who changes the file** is noticed at the next use, before anything of it is used. An older copy of the same vault is the exception, as below.
- **Somebody who changes `hosts.json`** cannot send a password to a host that it was not saved for.

## What it does not protect against

- **An old copy.** Somebody who can write to the folder can put back an older vault, which is valid. Thirl does not notice. That also brings back old passwords, and hosts that were on their lists.
- **A deleted file,** or one that was damaged on purpose. Then the passwords are gone, but nobody has read them.
- **A weak master password,** or one that is used elsewhere too.
- **Malware that runs as the user,** or an administrator, while the vault is open.
- **An interface that has been taken over.** The engine never gives it a password. But it can do what the user can do in Thirl, which includes using saved passwords at the hosts on their lists and seeing what is typed. To send one to another host, it needs the user's answer in a window of the system. That window gets the host from the engine, but the interface can rename a password, so only the host in it is sure.
- **A trusted host that is not itself.** `known_hosts` is a plain file too. Somebody who changes it and also controls the network can receive a password that is meant for a host on the list.
- The size of the file tells roughly how many passwords it holds, and `hosts.json` tells which hosts use one.
