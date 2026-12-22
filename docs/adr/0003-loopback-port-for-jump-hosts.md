# A loopback port for jump hosts

Thirl opens no network port, with one exception besides the port forwards a user asks for. SSH.NET can only connect to a TCP address, so reaching a host through a jump host needs a local forward on this computer. The port is random, listens on the loopback address only, and is open only while the session lives. Another local program could reach the far host's SSH port through it, but would still have to sign in there.

## Considered options

- **Our own copy of SSH.NET** with a way to connect over an existing channel: no port, but we would have to maintain a security-sensitive fork.
- **No jump hosts in version 1**: rejected, because they are how many networks are reached.
