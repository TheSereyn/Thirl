# Languages in the dev container

**Skip this step** when `.devcontainer/Dockerfile` is not `mcr.microsoft.com/devcontainers/base`: a language layer already set up the container. Add nothing to the setup report.

Otherwise the dev container has only Node (which Claude Code needs), the GitHub CLI and Claude Code. Using the languages from the stack step, offer one of these, with no default:

- **Language features**, one per language. Add each chosen feature to `features` in `.devcontainer/devcontainer.json`:

  | Language | Feature |
  |----------|---------|
  | Python | `"ghcr.io/devcontainers/features/python:1": {}` |
  | Node.js and TypeScript | already installed (the `node:2` feature); set its `version` if the project needs another |
  | Go | `"ghcr.io/devcontainers/features/go:1": {}` |
  | Java | `"ghcr.io/devcontainers/features/java:1": {}` |
  | Rust | `"ghcr.io/devcontainers/features/rust:1": {}` |
  | .NET | `"ghcr.io/devcontainers/features/dotnet:2": {}` |

- **The full universal image**, which has all of these and more preinstalled. It is large (several gigabytes) and built for `amd64` only, so it runs under emulation on Apple silicon. Its user is `codespace`, not `vscode`. Make all of these changes:
  1. In `.devcontainer/Dockerfile`, replace the `FROM` line with `FROM mcr.microsoft.com/devcontainers/universal:6-noble@sha256:2e679271a5a75d6da7b7271cb90149099e13142da89dd2f7225b23cf36dcc9fb`, and change `/home/vscode/.claude` and `vscode:vscode` to `/home/codespace/.claude` and `codespace:codespace`. Dependabot keeps the digest current.
  2. In `.devcontainer/devcontainer.json`, change `remoteUser` and `containerUser` to `codespace`, and `/home/vscode` to `/home/codespace` in `containerEnv` and `mounts`.
  3. Add no language features: the image already has them.

Then, if the stack step left the **Build and test** section without commands, propose each language's standard ones and add them once the user agrees.

Add a row to the setup report: "Dev container: rebuild needed", with the fix: run **Dev Containers: Rebuild Container** after setup, so the new languages are installed.

Done when `devcontainer.json` is valid JSON (`jq . .devcontainer/devcontainer.json`) and has the chosen features or the universal image.
