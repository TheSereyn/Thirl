# The SSH agent signs, and the user allows it first

A saved SSH host can sign in with the SSH agent of the user: the one of OpenSSH on Windows and Linux, and Pageant on Windows. The private keys never leave the agent. Thirl saves that the host uses the agent, and the fingerprint of one key if the user chose one. It asks the agent for each connection anew.

Thirl talks to the agent with the package SshNet.Agent (MIT licence), which depends only on SSH.NET. Its source was read before it was added: it opens the socket or the pipe of an agent, sends the window message of an older Pageant, and nothing else.

- **The user allows it in a window of the system**, which the page can neither answer nor change, before the page sees the keys or uses them. Thirl asks until a saved host uses the agent. So a page that was taken over cannot start to use the agent of somebody who does not use it in Thirl. Somebody who can change `hosts.json` can skip the question, but runs as the user, and can use the agent without Thirl.
- **What such a page can still do, once it is allowed:** sign in to a host of its choice with the keys in the agent, and read their names and fingerprints. It does not get a private key, and a signature counts only for the connection it was made for. An agent that asks before each use (`ssh-add -c`) stops this.
- **No question before a new host gets a key**, as with a key file ([ADR 0010](0010-key-files-stay-where-they-are.md)). Without a chosen key, a host learns every public key in the agent. That is what OpenSSH does too. The form suggests to choose one.
- **Which agent.** On Linux, the one that `SSH_AUTH_SOCK` names, and no other. On Windows, the pipe with OpenSSH's fixed name, and the pipe of Pageant with the user's own name in it, or else its window. Pageant can use another form of the name for an account of an organisation, and the window then answers. Thirl uses the keys of both.
- **The user has time to answer the agent.** It can ask before it signs, or wait for a touch on a security key. That time does not count as the host's. After two minutes, or after a no, Thirl goes on with the next key, and then with what else the host accepts.
- **SHA-1 only as a last resort**, as for a key file: an RSA key signs with it only for a host that is allowed older algorithms ([ADR 0009](0009-older-algorithms-are-a-choice-per-host.md)).

## Consequences

- **A host can hang up before the right key had its turn**, when the agent has many. An RSA key takes two tries, one for each kind of signature. Thirl then suggests to choose a key for the host.
- When only one way to sign is left, the agent is asked before the host has said that it knows the key. So the user can be asked about a key that the host then refuses.
- **Another program can pose as the agent on Windows.** Any user of the computer can take the pipe's name before the real agent does. It learns the username of each sign-in that it is asked to sign, and can offer keys of its own. It gets no secret, because Thirl sends an agent none. OpenSSH's own client has the same limit.
- A certificate in the agent is left out. So is a type of key that SshNet.Agent does not know.
- An agent that is locked looks like one without keys, so Thirl mentions both.
- An earlier Thirl takes a `hosts.json` with such a host for damaged, as with a key file. The file has the new member only for hosts that use it.
- Agent forwarding, where a host can use the agent, is not part of this.

## Considered options

- **Ask the user for each new host:** safer against a page that was taken over, but it would ask far more often than OpenSSH does, for a signature that the host cannot reuse.
- **Talk to the agent with code of our own:** no new package, but the protocol, two pipes and the window message of Pageant to look after.
