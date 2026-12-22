#!/usr/bin/env bash
# .NET tools for the dev container. Run by post-create.sh; idempotent.
set -euo pipefail

# Tool versions live in manifests in .devcontainer/, where Dependabot can read them.
DEVCONTAINER_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NUGET_MCP_VERSION="$(jq -er '.tools["nuget.mcp.server"].version' "$DEVCONTAINER_DIR/.config/dotnet-tools.json")"

dotnet --info

echo "  Installing NuGet MCP server (pinned v${NUGET_MCP_VERSION})"
# Installs the tool when it is missing, and otherwise moves it to the pinned version
dotnet tool update -g nuget.mcp.server --version "$NUGET_MCP_VERSION" --allow-downgrade
