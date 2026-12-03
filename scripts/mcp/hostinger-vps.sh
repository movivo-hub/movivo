#!/usr/bin/env bash
set -euo pipefail

MCP_PACKAGE="@hostinger/mcp@1.63.3"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

token="${HOSTINGER_API_TOKEN:-}"
if [[ -z "$token" ]] && command -v security >/dev/null 2>&1; then
  token="$(security find-generic-password -s hostinger-api-token \
    -a "${HOSTINGER_KEYCHAIN_ACCOUNT:-movivo}" -w 2>/dev/null || true)"
fi
if [[ -z "$token" ]]; then
  echo "hostinger-vps MCP: token ausente. Rode: security add-generic-password -U -s hostinger-api-token -a movivo -w" >&2
  exit 1
fi

node_bin="${NVM_DIR:-$HOME/.nvm}/versions/node/v$(cat "${REPO_ROOT}/.nvmrc" 2>/dev/null)/bin"
[[ -x "${node_bin}/npx" ]] && export PATH="${node_bin}:${PATH}"

export HOSTINGER_API_TOKEN="$token"
exec npx -y -p "$MCP_PACKAGE" hostinger-vps-mcp
