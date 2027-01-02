# Thirl

Thirl is an open-source, dark-themed terminal client for SSH, serial console and Telnet on Windows and Linux. Keep many sessions open in tabs, organise saved hosts in a searchable list, type once to broadcast to many hosts, and store credentials in an encrypted vault.

It is for people who look after many servers, network devices and serial consoles, and want them all in one window.

> **Status:** early development. The app connects to hosts over SSH, with a password, a key file, an SSH agent or a code, over Telnet, and to serial ports. Each session opens in a tab, and connects again when it drops, except on a serial port. It remembers the hosts you trust, and keeps a list of hosts, in folders and with a search, to open, and to switch between, with one click. A session with a typed address can be saved as a host. An SSH host can have a saved password, in an encrypted vault, and several hosts can share one. There is nothing to download yet.

## Getting started

Development happens in a dev container, which has the .NET SDK, Node, the GitHub CLI, Claude Code, Playwright and a virtual display.

1. Clone the repository and open it in VS Code with the Dev Containers extension (Docker or Podman).
2. Choose **Reopen in Container**.
3. To work with Claude Code, run `claude` in the container terminal and sign in. Run `gh auth login` to sign in to the GitHub CLI.

### Build and test

The C# code, from the repository root:

```bash
dotnet build
dotnet format --verify-no-changes
dotnet test
```

The interface, from `src/desktop`:

```bash
npm ci
npm run lint
npm run typecheck
npx playwright install chromium   # once; the dev container already has it
npm test
npm run build
```

The whole-app tests start the built app, so build both halves first. From `src/desktop`:

```bash
npm run test:app                                             # with a display
ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run test:app      # in the dev container
```

To measure how responsive the terminal is, in about ten minutes and on a quiet computer. It makes the production builds and prints gigabytes from a local host, with one session and with 100. It fails if a target of [#8](https://github.com/TheSereyn/Thirl/issues/8) or [#34](https://github.com/TheSereyn/Thirl/issues/34) is missed. Linux only:

```bash
npm run measure                                              # with a display
ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run measure       # in the dev container
```

Afterwards, run `npm run build` again before the whole-app tests, because this build starts the engine's Release build.

The tests that connect start a real OpenSSH server on the loopback address, with a temporary account that they remove again. They need Linux, `sshd` and `sudo` without a password, as in the dev container, and are skipped on Windows.

Every pull request runs these checks on Windows and Linux ([check.yml](.github/workflows/check.yml)). The whole-app tests run on Linux only.

### Run

Build the engine, then start the app:

```bash
dotnet build
cd src/desktop
npm ci
npm run dev
```

In the dev container, use the virtual display for the last command:

```bash
ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run dev
```

Turn the sandbox off only in the container, where the runtime blocks it.

### Make an AppImage

To run Thirl on a Linux desktop without the dev container, from `src/desktop`:

```bash
npm ci
npm run package
```

The result is `src/desktop/dist/thirl-<version>-x86_64.AppImage`. It includes .NET, so copy it to the desktop, make it executable with `chmod +x` and run it. It needs FUSE (`fusermount` or `fusermount3`). Without FUSE, start it with `--appimage-extract-and-run`.

### What Thirl saves

The keys of the hosts you trust are in `known_hosts`, in OpenSSH's format, in `~/.config/Thirl` on Linux and `%APPDATA%\Thirl` on Windows. Thirl understands plain entries only. If the file has wildcards, hashed names or markers such as `@revoked`, or is damaged, Thirl connects to nothing until it is corrected.

Its settings, such as the colours, font and line spacing of the terminal, are in `settings.json` in the same folder. If that file is damaged, Thirl says so and starts with the defaults. The next setting you change starts a new file, and a copy of the damaged one stays beside it as `settings.json.damaged` (then `.damaged-2`, and so on).

The hosts you save, and their folders, are in `hosts.json` in the same folder, as plain text that only you can read. It never holds a password, so keep them out of the notes too. Thirl refuses an address such as `admin:secret@switch-1.example.com`, and takes the secret out if an earlier version saved one. If any part of the file is damaged, Thirl says so and shows an empty list. The next host or folder you add then starts a new file, and a copy of the damaged one stays beside it, as for the settings, but without the passwords that Thirl can recognise in addresses. A copy that an earlier version made can still have one, so delete it when you no longer need it.

Some old switches and routers offer only older algorithms, such as SHA-1 and CBC, which are less safe. Thirl refuses them unless you turn on "Allow older algorithms" for a saved host, or allow them when a connection fails because of this. For an address that you have not saved, that counts for the session only. Thirl still prefers newer ones, and shows which older ones a session relies on.

A saved SSH host can sign in with a key file instead of a password: an RSA, ECDSA or Ed25519 key in the format of OpenSSH or PuTTY. Thirl saves only where the file is, and asks for its passphrase when you connect. It keeps the passphrase for the session, as it does a password, and never saves it. An old host may accept an RSA key only when you allow older algorithms for it. On Windows, the file has to be on this computer, and not at a path that starts with `\\`.

It can also sign in with an SSH agent: the one of OpenSSH, or Pageant on Windows. You choose one of its keys for a host, or let Thirl try them all. The private keys stay in the agent, and Thirl saves only the fingerprint of the key you chose. It first asks you, in a separate window, whether it may use the agent. On Linux, Thirl finds the agent through `SSH_AUTH_SOCK`, so that has to be set when Thirl starts. Certificates are not supported.

The passwords you save are in `vault` in the same folder, encrypted. Thirl creates it when you save the first one, and you choose a master password for it. **Nobody can recover the master password. If you forget it, the saved passwords are lost.** Thirl asks for it once after each start, when a saved password is first needed. You can change it in the settings, but older copies of the file still open with the old one. Before a saved password goes to a host for the first time, Thirl asks you in a separate window, unless you saved it for that host. When a host refuses a saved password, you can type the right one there and update it, for all hosts that use it or for that host only. The settings list them by name, with the hosts that use each one, and keep those that no host uses apart. There you can rename, replace or delete one, but Thirl never shows a password. If the file is damaged, Thirl says so and leaves it as it is, so keep a copy of it. [The vault file](docs/vault-format.md) says how it is made, and what it does and does not protect against. An earlier version of Thirl that finds a host with a saved password, a key file or the SSH agent, or one that may use older algorithms, calls `hosts.json` damaged.

## Architecture

This project has two halves: an Electron, React and TypeScript interface, and a separate .NET process that holds the business logic in C#. The layout, with the feature projects still to come, is:

```
src/
├── desktop/                # Electron app
│   └── src/
│       ├── main/           # Windows, app lifecycle, the .NET process
│       ├── preload/        # The small, typed API the interface can call
│       └── renderer/       # React interface
├── Thirl.Engine/           # .NET process: message handling, composition root
├── Thirl.Sessions/         # Sessions: addresses, trusted hosts, status and output. No infrastructure
├── Thirl.Hosts/            # The saved hosts and their rules
├── Thirl.Vault/            # The encrypted file with the saved passwords, and its rules
├── Thirl.Ssh/              # The SSH connection behind a session, with SSH.NET
├── Thirl.Serial/           # The serial port behind a session, with System.IO.Ports
├── Thirl.Telnet/           # The Telnet connection behind a session, with a client of our own
├── Thirl.<Feature>/        # One per feature to come
└── Thirl.Contracts/        # Records exchanged with the interface
tests/
├── Thirl.Engine.Tests/     # The engine, through its messages
├── Thirl.Sessions.Tests/   # Rules with many cases, such as matching trusted hosts
├── Thirl.Vault.Tests/      # The vault, with a file that another program made
└── openssh-server/         # Starts a real OpenSSH server for the tests
```

[AGENTS.md](AGENTS.md) describes how we work and the design rules, and [CODING_STANDARDS.md](CODING_STANDARDS.md) has the coding standards.

## License

Apache License 2.0. See [LICENSE](LICENSE).
