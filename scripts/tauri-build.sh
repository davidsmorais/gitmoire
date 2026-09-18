#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "$(uname -s)" = "Linux" ]; then
  export NO_STRIP=1
  plugin="$HOME/.cache/tauri/linuxdeploy-plugin-gtk.sh"
  if [ -f "$plugin" ]; then
    python3 - "$plugin" <<'EOF'
import sys
path = sys.argv[1]
src = open(path).read()
orig = src
if '[ -e "$elem" ] || continue' not in src:
    src = src.replace(
        '    for elem in "${src[@]}"; do\n',
        '    for elem in "${src[@]}"; do\n        [ -e "$elem" ] || continue\n',
        1,
    )
if 'mkdir -p "$(dirname "$APPDIR/$gdk_pixbuf_cache_file")"' not in src:
    src = src.replace(
        '    "$gdk_pixbuf_query" > "$APPDIR/$gdk_pixbuf_cache_file"',
        '    mkdir -p "$(dirname "$APPDIR/$gdk_pixbuf_cache_file")"\n    "$gdk_pixbuf_query" > "$APPDIR/$gdk_pixbuf_cache_file"',
        1,
    )
if 'echo "WARNING: loaders.cache file is missing"\nfi\nsed -i' in src:
    src = src.replace(
        'echo "WARNING: loaders.cache file is missing"\nfi\nsed -i',
        'echo "WARNING: loaders.cache file is missing"\nelse\n    sed -i',
        1,
    )
    src = src.replace(
        'sed -i "s|$gdk_pixbuf_moduledir/||g" "$APPDIR/$gdk_pixbuf_cache_file"',
        'sed -i "s|$gdk_pixbuf_moduledir/||g" "$APPDIR/$gdk_pixbuf_cache_file"\nfi',
        1,
    )
if 'echo "WARNING: immodules.cache file is missing"\n        fi\n        sed -i' in src:
    src = src.replace(
        'echo "WARNING: immodules.cache file is missing"\n        fi\n        sed -i',
        'echo "WARNING: immodules.cache file is missing"\n        else\n            sed -i',
        1,
    )
    src = src.replace(
        'sed -i "s|$gtk3_libdir/3.0.0/immodules/||g" "$APPDIR/$gtk3_immodules_cache_file"',
        'sed -i "s|$gtk3_libdir/3.0.0/immodules/||g" "$APPDIR/$gtk3_immodules_cache_file"\n        fi',
        1,
    )
if '[ -d "$directory" ] || continue' not in src:
    src = src.replace(
        'for directory in "${PATCH_ARRAY[@]}"; do\n',
        'for directory in "${PATCH_ARRAY[@]}"; do\n    [ -d "$directory" ] || continue\n',
        1,
    )
if src != orig:
    open(path, "w").write(src)
    print("patched linuxdeploy-plugin-gtk.sh for Arch/Omarchy")
EOF
  fi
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
