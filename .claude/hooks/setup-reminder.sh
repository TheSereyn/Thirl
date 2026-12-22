#!/usr/bin/env bash
# SessionStart hook: reminds the user to run /setup while the template's
# placeholders remain, and stays silent once /setup has filled them.
# The token is built in two parts so that /setup's find-and-replace never
# rewrites this script.
set -u
cd "${CLAUDE_PROJECT_DIR:-.}" 2>/dev/null || exit 0
open='{{'
token="${open}PROJECT_NAME}}"
if grep -qsF "$token" AGENTS.md README.md; then
  cat <<'JSON'
{
  "systemMessage": "This project has not been set up yet. Run /setup to name it, choose a licence and configure it.",
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "The project still contains the template's placeholder tokens, so /setup has not run. Before starting project work, remind the user that /setup configures the project, and suggest running it first."
  }
}
JSON
fi
exit 0
