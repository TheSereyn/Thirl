# Thirl

Thirl is an open-source, dark-themed terminal client for SSH, serial console and Telnet on Windows and Linux. Keep many sessions open in tabs, organise saved hosts in a searchable list, type once to broadcast to many hosts, and store credentials in an encrypted vault.

## Project profile

`/setup` fills this section; update it when the stack or obligations change.

- **Stack:** C# on .NET 11 for the business logic, in a separate process; Electron, React and TypeScript for the interface.
- **App ID:** `com.thesereyn.thirl`. It must not change after a release.
- **Target platforms:** Windows and Linux
- **Linux package formats:** AppImage
- **Compliance frameworks:** None. Revisit GDPR if the app gains telemetry, crash reports, accounts or cloud sync.

## How we work

Work in **vertical slices**. Each slice, small or large, ends in a feature you can run and use: a minimum viable product at the feature level, not production polish. Keep each unit of work small and complete.

The workflow comes from [Matt Pocock's skills](https://github.com/mattpocock/skills), the `mattpocock-skills` plugin that the dev container installs. Skills marked _(you run it)_ are started by the user as slash commands; the agent suggests them at the right moment.

1. **Shape the idea** with `/grill-with-docs` _(you run it)_: an interview that sharpens the idea and records terms in `GLOSSARY.md` and hard-to-reverse decisions in `docs/adr/` as they are resolved.
2. **Write the spec** with `/to-spec` _(you run it)_: the conversation becomes a spec issue on GitHub.
3. **Cut the tickets** with `/to-tickets` _(you run it)_: the spec becomes tracer-bullet tickets, sub-issues with blocking edges, each a vertical slice that ends in something runnable.
4. **Build each ticket** with `/implement` _(you run it)_: it builds the ticket test-first through `tdd`, commits, then runs `mattpocock-skills:code-review` on the session's commits. Use `/implement-spec` _(you run it)_ to build a whole spec in parallel instead. Run `/clear` between tickets.
5. **Open the pull request**: the `pr` skill shapes its body.
6. **Look back** with `/retro` _(you run it)_ after a build, to improve the checks, `CODING_STANDARDS.md` and this file.

Keep steps 1 to 3 in one conversation: do not compact or clear between `/grill-with-docs` and `/to-tickets`. Before a release, run the **release gate** (the `release-gate` skill).

Other skills from the plugin:

- `diagnosing-bugs` for hard bugs and performance regressions.
- `/triage` _(you run it)_ for issues and pull requests we did not create. Never for tickets from `/to-tickets`.
- `/wayfinder` _(you run it)_ for work too big for one session: it plans a map of decision tickets, then hands off to `/to-spec`.
- `codebase-design` for the deep-module vocabulary, and `/improve-codebase-architecture` _(you run it)_ to find deepening opportunities.
- `mattpocock-skills:research`, `mattpocock-skills:prototype`, `handoff` and `wizard`.

Use the full `mattpocock-skills:` name for `code-review`, `research` and `prototype`, because Claude Code has built-in skills with the same names.

Design with **deep modules** and a **loose Clean Architecture**. `codebase-design` has the vocabulary:

- A module has a small interface with real behaviour behind it. Callers should need to know little to use it.
- The dependency rule: business rules sit at the centre and depend on nothing outward. Infrastructure (databases, HTTP clients, messaging, the file system) depends inward, through interfaces the core owns, at the seams.
- Entry points (endpoints, UI, commands) compose the application and hold no business logic.
- Name modules and folders after the product and its features, not after the layers.
- Size the structure to the project: folders in one module are fine while it is small; split into separate modules or packages once it has real substance.

Build with **TDD**: red, green, refactor, one vertical slice at a time, through the `tdd` skill. Test failure cases as well as success (a regex that rejects what it should, an endpoint that returns 400 on bad input). Cover behaviour that matters, not every line. When requirements change, review the existing tests against them and delete or rewrite the ones that no longer fit.

Keep **momentum**. Tests must pass before a commit, but a bug that is not quick to fix and does not block the current slice gets recorded as a GitHub issue (with what you saw and how to reproduce it), and work moves on. Deeper security review happens at the **release gate** before a release, not on every commit.

### Git flow

- One feature branch per slice or issue, branched from the default integration branch. Open a pull request for review; the owner reviews and merges.
- Commit small and often: a commit per red, green or refactor step is normal.
- Conventional commit messages: `feat:`, `fix:`, `test:`, `refactor:`, `docs:`, `chore:`. Reference the issue in every commit (`#12`, and `Closes #12` in the one that finishes it), so code review can find the spec.

## Coding standards

[CODING_STANDARDS.md](CODING_STANDARDS.md) holds the code-quality rules: the language-neutral principles first, then a section for each part of the stack. Read it before writing code. Reviews check changes against it.

## Build and test

Use the stack's own build and test commands. A change is done when the project builds and its tests pass with no warnings. The stack sections below list their commands; `/setup` records any others here.

## Dependencies

- Add a dependency only when the task needs it and the platform has no equivalent.
- Prefer MIT or Apache 2.0 licences and well-maintained packages with a clear publisher.
- Pin versions through the stack's lockfile or central version file.
- A new dependency is an ask-first decision.

## Security

- Validate every external input at the boundary; check ownership before acting on a client-supplied identifier.
- Parameterise SQL and shell arguments; encode output for its context (HTML, URL, JSON).
- Secrets come from a local secret store in development and from a secret store or environment variables in production. Nothing secret goes in source, config files or logs.
- Log opaque identifiers, never PII, tokens or full request and response bodies.
- Think through STRIDE threats when designing anything that crosses a trust boundary.
- For a security review, start from `security-review-core`. Track findings with `security-register`: an exploitable finding goes in a private security advisory, never a public issue.

## Ask first

Stop and ask before coding when any of these is unclear or about to change:

- The scope of the slice and what "done" means.
- Architecture boundaries: new modules, module splits, where a responsibility lives.
- Security-sensitive behaviour: authentication, authorisation, secrets, personal or regulated data.
- A new dependency, a change to the build or analyzer settings, or a change to CI.
- Deployment target, environments, or non-functional targets (latency, throughput, cost).
- Anything that would depart from this file.

## Skills

The workflow skills come from the `mattpocock-skills` plugin (see [How we work](#how-we-work)). The project's own skills live in `.claude/skills/`. Reach for them by name:

- **Releasing:** `release-gate` (open bugs, deep security and code review, fix-or-ship decision).
- **Security** (entry point `security-review-core`): `owasp-secure-code-review`, `ci-cd-ssdf-security`, `security-register`.
- **Compliance** (only for the frameworks in [Project profile](#project-profile)): `compliance-gdpr`, `compliance-hipaa`, `compliance-iso27001`, `compliance-pcidss`, `compliance-soc2`.

## Agent skills

### Issue tracker

Issues and specs live in this repository's GitHub Issues, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels, each named after its role. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the root, created when first needed. See `docs/agents/domain.md`.


## .NET

This template's stack is C# on .NET 11, in the template's dev container.

- **Root namespace:** `Thirl`
- Name projects after the product and its features, not after the layers (no `.Domain` or `.Application` projects by default).

### Build and test

```bash
dotnet build          # warnings are errors
dotnet test           # TUnit on Microsoft Testing Platform
dotnet list package --vulnerable --include-transitive
```

A change is done when `dotnet build` and `dotnet test` pass with no warnings. The C# rules are in the .NET section of [CODING_STANDARDS.md](CODING_STANDARDS.md); TUnit syntax is in `tunit-testing`.

### Check .NET APIs against Microsoft Docs

Training data lags behind .NET. Before relying on a .NET, C#, ASP.NET Core or Azure SDK API, a package version, or a claim that a feature exists in the version in use, look it up with the Microsoft Learn MCP server (`microsoft-learn` in `.mcp.json`). Use the NuGet MCP server (`nuget`) for package versions and vulnerabilities. Prefer what the BCL and framework already provide over a new package.

### Packages

Versions live in `Directory.Packages.props` (central package management); project files reference packages without versions.

Each project's `packages.lock.json` pins the packages that those bring along. `dotnet restore` and `dotnet build` update it; commit it with the change that caused it. CI restores with `--locked-mode` and fails on a stale one. Dependabot does not update the lock files of projects that get a package only through another project ([dependabot-core#13950](https://github.com/dependabot/dependabot-core/issues/13950)). When its pull request fails with NU1004, run `dotnet restore` on its branch and commit the lock files.

### .NET security

- Secrets come from `dotnet user-secrets` in development.
- Skills: `dotnet-security-review` (the .NET examples for `security-review-core`, `owasp-secure-code-review` and `ci-cd-ssdf-security`), `security-sources`, `csharp-codeql-cwe`, `secrets-and-configuration`, `data-access-and-validation`, `serialization-file-upload-and-deserialization`, `supply-chain-and-dependencies`.

### .NET skills

`tunit-testing`, `code-analyzers`.


## Browser automation

The Playwright CLI is installed in the dev container, with browsers, and its skill is in `.claude/skills/`. Run `playwright-cli --help` for the commands. Use it to check UI behaviour in a real browser after a UI change.


## Desktop app

This template builds Windows and Linux desktop apps. The interface is Electron, React and TypeScript, and the business logic is C# in a separate .NET process. The rules for both halves are in the Desktop section of [CODING_STANDARDS.md](CODING_STANDARDS.md).

The template ships no Electron or .NET projects and pins no Electron version. Create them with the current create commands when the first slice needs them: the `electron-dotnet` skill has the commands, what to change in the generated app, and how to connect the two halves.

### Structure

| Part | Location | Holds |
|------|----------|-------|
| Renderer | `src/desktop/src/renderer/` | React components and view state. No business rules, no Node access |
| Preload | `src/desktop/src/preload/` | One small, typed API, with a function for each thing the interface can ask for |
| Main process | `src/desktop/src/main/` | Windows, menus, app lifecycle, and starting, stopping and calling the .NET process |
| Engine | `src/<Project>.Engine/` | The .NET process, which the skills call the host: message handling and composition. No business rules |
| Features | `src/<Project>.<Feature>/` | Business rules and use cases in C# |
| Contracts | `src/<Project>.Contracts/` | The records exchanged with the interface |

Calls go one way: renderer, preload, main process, engine, feature. The renderer never reaches the engine, the file system or the network on its own.

### Build and test the interface

`dotnet build` and `dotnet test` cover the C# half. The Electron app has its own commands, run in `src/desktop`:

```bash
npm ci
npm run lint
npm run typecheck
npm test              # Vitest
npm run build
npm audit             # vulnerable packages
npm run test:app      # Playwright, on the built app; needs dotnet build first
```

A change is done when the commands for the half it touches pass with no warnings, and both halves when it changes a contract.

### What the dev container can and cannot show

The dev container suits the .NET code, the interface code and tests on a virtual display. Start anything that opens a window with `xvfb-run -a`, for example `ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a npm run dev` (only in the container: its runtime blocks Chromium's process sandbox). It cannot show how the app behaves on a real desktop: windows and menus, tray icons, notifications, file dialogs, the credential store, installers and updates. Try those on Windows and Linux before a release, and say which of them you have not tried.

### Desktop security

- The renderer is untrusted. Keep the sandbox and context isolation on, and give it one preload function for each action, never raw IPC.
- The page's content security policy allows inline styles (`style-src 'unsafe-inline'`), because xterm.js writes its own `<style>` elements. The owner accepted this on 2026-12-23. Script rules stay strict: `script-src 'self'` and nothing inline.
- Every IPC handler checks who sent the message and validates its arguments. The engine validates every message again.
- Start processes with an argument array and no shell. The app opens no network port. The exceptions are the port forwards a user asks for and the loopback port for a jump host ([ADR 0003](docs/adr/0003-loopback-port-for-jump-hosts.md)).
- Saved secrets live only in the encrypted vault, which the engine owns ([ADR 0001](docs/adr/0001-portable-vault-instead-of-the-os-credential-store.md)). This replaces the `safeStorage` advice in `electron-security`. A secret the user types passes through the renderer once and is not kept there. The engine keeps a typed password in memory, encrypted, only to sign its session in again or until the user has saved it ([ADR 0006](docs/adr/0006-passwords-kept-in-memory-to-reconnect.md)).
- `electron-security` has the code and the review checklist. Use it with `security-review-core`.

### Desktop skills

`electron-dotnet`, `electron-security`, `desktop-packaging` (installers, signing, updates and CI), and `css-design-system` with its React rules in `react.md`.

### Desktop ask-first triggers

Also ask before coding when these are unclear or about to change: target platforms and package formats, how the two halves communicate, anything that opens a network port, what is stored on the user's machine and where, permissions a package asks for, and anything sent from the user's machine (telemetry, crash reports, update checks).
