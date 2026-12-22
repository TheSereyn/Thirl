#!/usr/bin/env bash
# Playwright and its CLI for the dev container. Run by post-create.sh; idempotent.
set -euo pipefail

# Pinned versions are read from package.json, where Dependabot can update them.
PACKAGE_JSON="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/package.json"
PLAYWRIGHT_CLI_VERSION="$(jq -er '.dependencies["@playwright/cli"]' "$PACKAGE_JSON")"
PLAYWRIGHT_VERSION="$(jq -er '.dependencies.playwright' "$PACKAGE_JSON")"

echo "  Installing Playwright ${PLAYWRIGHT_VERSION} and CLI ${PLAYWRIGHT_CLI_VERSION}"
npm install -g \
  "@playwright/cli@${PLAYWRIGHT_CLI_VERSION}" \
  "playwright@${PLAYWRIGHT_VERSION}"
# Writes the Playwright CLI skill into .claude/skills/ in the project
playwright-cli install --skills

echo "  Installing Playwright browser binaries (this may take 5-10 minutes)"
playwright install --with-deps
