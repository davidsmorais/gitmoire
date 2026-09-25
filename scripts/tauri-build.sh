#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -z "${TAURI_SIGNING_PRIVATE_KEY:-}" ]; then
  signing_key="${TAURI_SIGNING_PRIVATE_KEY_FILE:-$HOME/.tauri/gitmoire.key}"
  if [ -f "$signing_key" ]; then
    TAURI_SIGNING_PRIVATE_KEY="$(cat "$signing_key")"
    export TAURI_SIGNING_PRIVATE_KEY
    export TAURI_SIGNING_PRIVATE_KEY_PASSWORD="${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}"
  fi
fi

if [ "$(uname -s)" = "Linux" ]; then
  export NO_STRIP=1
  bash "$(dirname "$0")/patch-linuxdeploy-gtk.sh"
fi

set +e
pnpm exec tauri build "$@"
status=$?
set -e
if [ $status -ne 0 ] && [ "$(uname -s)" = "Linux" ]; then
  if ls src-tauri/target/release/bundle/appimage/*.AppImage >/dev/null 2>&1; then
    echo "tauri build reported an error (often updater signing without TAURI_SIGNING_PRIVATE_KEY), but AppImage bundle(s) exist:"
    ls src-tauri/target/release/bundle/appimage/*.AppImage
    exit 0
  fi
fi
exit $status
