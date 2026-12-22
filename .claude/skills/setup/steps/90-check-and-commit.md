# Check, commit and next steps

## Check the environment

Run each check, add it to the setup report, then show the whole report as a table (check, result, fix):

| Check | Command | Passes when |
|-------|---------|-------------|
| Build and test | the build and test commands in `AGENTS.md`, unless a stack step already added them to the report | No errors. A project with no code yet may only warn that there is nothing to build; that is expected |
| GitHub CLI | `gh auth status` | Signed in; otherwise the fix is `gh auth login` |
| Claude Code sign-in | `echo "$CLAUDE_CONFIG_DIR"` | It prints the `target` of the `claude-code-config` mount in `.devcontainer/devcontainer.json` (`/home/vscode/.claude`, or `/home/codespace/.claude` with the universal image), the volume that keeps the sign-in across rebuilds |
| Plugins | `claude plugin list` | `mattpocock-skills` is installed and enabled; otherwise the fix is `claude plugin install mattpocock-skills@claude-plugins-official --scope project` |

Done when every check has a result. A failing check is reported with its fix; it does not stop setup.

## Commit

Show `git status`, then offer to commit everything as `chore: set up the project from the template`. Commit only if the user agrees; never push.

## Plan the first slice

Tell the user how to plan the first piece of work: run `/grill-with-docs` to shape the idea, then `/to-spec` and `/to-tickets` to put a first slice on GitHub, then `/implement` for each ticket (see How we work in `AGENTS.md`). These are user-run commands, so do not start them yourself. If a step changed the dev container, remind the user to rebuild it first. Finish with a summary of what setup changed.
