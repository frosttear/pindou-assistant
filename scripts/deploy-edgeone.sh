#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

project=${EDGEONE_PROJECT_NAME:-pindou-assistant}
bash scripts/build-edgeone.sh
args=(makers deploy ./build/edgeone --name "$project" --env production --skip-ai-gateway-sync)
if [[ -n ${EDGEONE_API_TOKEN:-} ]]; then
  args+=(--token "$EDGEONE_API_TOKEN")
fi
exec npx --yes edgeone@1.7.16 "${args[@]}"
