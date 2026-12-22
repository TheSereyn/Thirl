---
name: setup
description: "First-run setup for a project created from this template: names it, chooses a licence, records the stack and compliance frameworks, rewrites the README, turns on Dependabot, creates the workflow labels, checks the environment and explains how to plan the first slice."
disable-model-invocation: true
---

# Setup

Configure this repository as the user's own project. The work is split into step files in `steps/`, which the template's layers contribute: a language layer adds its own steps between the shared ones.

## How to run

1. List the step files: `ls .claude/skills/setup/steps/`.
2. Work through them **in name order**, reading each one just before you do it. Each step ends on a "Done when" check.
3. Ask questions in one batch per step, offer the defaults the step shows, and change nothing outside the repository. Where a step says there is no default, offer the choices without preselecting one.
4. Keep a **setup report** as you go: a table with the columns check, result and fix. A step that runs a check adds a row; a step that is skipped adds a row saying why. The last step prints the table.

## Re-running

The first step finds out whether setup has already run. If it has, offer to re-run single steps by name (for example the stack, compliance, labels or environment check) instead of the whole sequence.

## Rules

- Leave `.claude/skills/setup/` and `.claude/hooks/` unchanged: they must keep working for the next project made from the template.
- Never push, and commit only when the user agrees.
