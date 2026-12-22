# SSH.NET, because version 1 must reach legacy devices

Thirl uses SSH.NET, with the SshNet.Agent add-on for signing in with an SSH agent. Many switches and routers offer only old algorithms (SHA-1 key exchange, CBC ciphers), and of the .NET libraries we compared only SSH.NET still has them. Those algorithms are off by default and enabled per connection, with a warning. The cost is that SSH.NET has no agent forwarding, which version 1 therefore leaves out, and no jump host support ([ADR 0003](0003-loopback-port-for-jump-hosts.md)).

## Considered options

Compared in December 2026:

- **SshSharp**: has agent forwarding and jump hosts, but leaves out legacy algorithms by design. Its repository was two months old and its cryptography had had no outside review.
- **Tmds.Ssh**: has jump hosts and agent sign-in, but none of the SHA-1 key exchanges.
