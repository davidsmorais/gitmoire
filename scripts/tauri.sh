#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" = "build" ]; then
  shift
  exec bash scripts/tauri-build.sh "$@"
fi
exec pnpm exec tauri "$@"
