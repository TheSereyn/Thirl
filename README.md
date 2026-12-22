# Thirl

Thirl is an open-source, dark-themed terminal client for SSH, serial console and Telnet on Windows and Linux. Keep many sessions open in tabs and split panes, organise saved connections in a searchable library, type once to broadcast to many hosts, and store credentials in an encrypted vault.

It is for people who look after many servers, network devices and serial consoles, and want them all in one window.

> **Status:** early development. The app opens and starts its engine, but cannot connect to a host yet. There is nothing to download.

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
├── Thirl.<Feature>/        # One per feature: business rules and use cases, no infrastructure
└── Thirl.Contracts/        # Records exchanged with the interface
tests/
```

[AGENTS.md](AGENTS.md) describes how we work and the design rules, and [CODING_STANDARDS.md](CODING_STANDARDS.md) has the coding standards.

## License

Apache License 2.0. See [LICENSE](LICENSE).
