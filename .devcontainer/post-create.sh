#!/usr/bin/env bash
# post-create.sh — dev container setup, run once after the container is created.
# Runs the shared steps, then each script in post-create.d/ in name order, which
# the template's layers contribute (for example the .NET tools or Playwright).
# Idempotent: safe to re-run on container rebuild.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASHRC_MARKER="# TheSereyn devcontainer managed block"

echo "==> Dev container setup starting..."

echo "--> Verifying tool versions"
node --version
gh --version
claude --version

# ── Shell integration (idempotent via marker) ─────────────────────────
echo "--> Configuring shell integration"
if ! grep -qF "$BASHRC_MARKER" "$HOME/.bashrc" 2>/dev/null; then
  cat >> "$HOME/.bashrc" << 'BASHRC'
# TheSereyn devcontainer managed block
# Ensure ~/.local/bin is on PATH (user-installed tools)
export PATH="$HOME/.local/bin:$PATH"
# End TheSereyn managed block
BASHRC
  echo "  .bashrc: managed block added"
else
  echo "  .bashrc: managed block already present, skipping"
fi

# ── Claude Code plugins ───────────────────────────────────────────────
# enabledPlugins in .claude/settings.json turns a plugin on but never downloads
# it, so install each one at project scope. This works before sign-in. A failed
# install does not stop the container: the message says how to retry.
echo "--> Installing Claude Code plugins"
WORKSPACE_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
SETTINGS="$WORKSPACE_DIR/.claude/settings.json"
mapfile -t PLUGINS < <(jq -r '.enabledPlugins // {} | to_entries[] | select(.value == true) | .key' "$SETTINGS")
# A project-scope install records the plugin in .claude/settings.json, where it
# already is. Keep the committed file byte for byte if its content is unchanged,
# so a new project does not start with a modified file.
SETTINGS_BEFORE="$(mktemp)"
cp "$SETTINGS" "$SETTINGS_BEFORE"
for plugin in "${PLUGINS[@]}"; do
  # HTTPS, so cloning the marketplace needs no GitHub SSH key
  if (cd "$WORKSPACE_DIR" && CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1 claude plugin install "$plugin" --scope project); then
    echo "  $plugin: installed"
  else
    echo "  WARNING: $plugin did not install. Retry with: claude plugin install $plugin --scope project"
  fi
done
if [[ "$(jq -cS . "$SETTINGS")" == "$(jq -cS . "$SETTINGS_BEFORE")" ]]; then
  cp "$SETTINGS_BEFORE" "$SETTINGS"
fi
rm -f "$SETTINGS_BEFORE"

# ── Steps from the template's layers ──────────────────────────────────
for step in "$SCRIPT_DIR"/post-create.d/*.sh; do
  [[ -e "$step" ]] || continue
  echo "--> $(basename "$step")"
  bash "$step"
done

echo "==> Dev container setup complete."
echo ""
echo "Next steps:"
echo "  - Run 'claude' and sign in (the sign-in survives rebuilds)"
echo "  - Approve the project MCP servers when Claude Code asks, if it has any"
echo "  - Run /setup in Claude Code to configure the project"
