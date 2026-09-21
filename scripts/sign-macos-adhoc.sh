#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 1 ]; then
  echo "usage: $0 /path/to/gitmoire.app" >&2
  exit 64
fi

app="$1"

if [ ! -d "$app" ]; then
  echo "error: no .app bundle at '$app'" >&2
  exit 66
fi

if ! command -v codesign >/dev/null 2>&1; then
  echo "error: codesign not found (macOS only)" >&2
  exit 69
fi

codesign --force --sign - "$app"
codesign --verify --strict --verbose=2 "$app"
echo "ad-hoc signed: $app"
