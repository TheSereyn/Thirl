# {{PROJECT_NAME}}

{{DESCRIPTION}}

**Template: TheSereyn.Templates.Desktop.** Windows and Linux desktop apps with an Electron, React and TypeScript interface, and business logic in C#.

> **This README comes from the template.** Running `/setup` in Claude Code rewrites it as your project's own README.

## Getting started

1. Click **Use this template** on GitHub, clone your new repository and open it in VS Code with the Dev Containers extension (Docker or Podman).
2. **Reopen in Container.** The container installs the .NET SDK, Node, Claude Code, the GitHub CLI, the MCP tools, Playwright with its browsers and a virtual display, and Matt Pocock's skills plugin.
3. In the container terminal, run `claude` and sign in, then run `gh auth login` if the GitHub CLI is not signed in.
4. In Claude Code, run **`/setup`**. It names the project, asks which licence to use (there is no default), records the stack, target platforms, package formats and compliance frameworks, rewrites this README and checks the environment. Until it has run, Claude Code reminds you at the start of each session.

### Manual setup (without Claude Code)

1. Replace the placeholder tokens in every file: `{{PROJECT_NAME}}`, `{{NAMESPACE}}` (root namespace, for example `Acme.Orders`) and `{{DESCRIPTION}}`.
2. Add a `LICENSE` file. The template ships none, so nothing is licensed until you choose.
3. Create the solution: `dotnet new sln -n <ProjectName>`.
4. Rename `.github/dependabot.yml.template` to `.github/dependabot.yml`.
5. Read `AGENTS.md` and `CODING_STANDARDS.md` for the approach and standards.

## What's included

.NET 11 with analyzers and TUnit, `AGENTS.md` and `CODING_STANDARDS.md`, Claude Code skills in `.claude/skills/` (setup, release gate, security review, compliance, Electron with .NET, Electron security, desktop packaging, CSS design system), Playwright, Matt Pocock's skills for the workflow, and the Microsoft Learn and NuGet MCP servers.

The template ships no Electron or .NET projects and pins no Electron version. You create both with the current tools, so they start up to date.

## Architecture

A suggested layout once the project has substance (see `AGENTS.md`):

```
src/
├── desktop/                # Electron app
│   └── src/
│       ├── main/           # Windows, app lifecycle, the .NET process
│       ├── preload/        # The small, typed API the interface can call
│       └── renderer/       # React interface
├── <Project>.Host/         # .NET process: message handling, composition root
├── <Project>.Orders/       # A feature: business rules and use cases, no infrastructure
└── <Project>.Contracts/    # Records exchanged with the interface
tests/
```

---

*Composed from [TheSereyn.Templates](https://github.com/TheSereyn/TheSereyn.Templates) @ v0.6.1*
