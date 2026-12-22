#!/usr/bin/env bash
# Patches tauri's cached linuxdeploy GTK plugin so the AppImage build tolerates
# missing caches and never ships the build host's libwayland-* (see DECISIONS.md
# G47). Safe to run repeatedly.
#
# The plugin is patched on a TEMP copy that must pass `bash -n` before it
# replaces the cache entry, and every multi-line rewrite is a single atomic
# substitution. Upstream drift therefore fails loudly here instead of leaving a
# half-patched plugin that bash cannot parse: that broke the Linux release
# build with a cryptic `failed to run linuxdeploy` (CI run 38300940398 — the
# appended `fi` patterns only matched the old `$APPDIR/$var` form, not the
# current `$APPDIR/${var/...}` form, leaving unclosed `if/else` blocks).
set -euo pipefail
plugin="${1:-$HOME/.cache/tauri/linuxdeploy-plugin-gtk.sh}"
if [ ! -f "$plugin" ]; then
  # Fresh runner: tauri downloads the plugin lazily during bundling, which is
  # too late to patch. Seed the cache so the patched copy is the one it uses.
  mkdir -p "$(dirname "$plugin")"
  curl -fsSL \
    https://raw.githubusercontent.com/tauri-apps/linuxdeploy-plugin-gtk/master/linuxdeploy-plugin-gtk.sh \
    -o "$plugin" || { rm -f "$plugin"; echo "warning: could not seed linuxdeploy-plugin-gtk.sh; continuing unpatched" >&2; exit 0; }
  chmod +x "$plugin"
fi
tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT
cp "$plugin" "$tmp"
python3 - "$tmp" <<'EOF'
import re
import sys
path = sys.argv[1]
src = open(path).read()
orig = src

def close_cache_block(src, warning):
    """Rewrite `if missing; warn; fi; sed...` as `if/else/sed/fi` atomically.

    Without the `else`, `set -e` aborts the plugin when the cache file is
    missing because the unconditional `sed` fails. The rewrite is one regex
    substitution so the block can never be left half-patched (an unclosed
    `if` is a syntax error that kills the whole AppImage bundling step).
    Exits non-zero when the WARNING marker is present but in neither the
    unpatched nor the patched shape, so upstream rewrites fail loudly here.
    """
    old = re.compile(
        r'(?m)^(?P<ind>[ \t]*)if \[ ! -f (?P<path>[^\n]+) \]; then\n'
        r'(?P<echo>(?P=ind)[ \t]+echo "WARNING: ' + re.escape(warning) + r'"[^\n]*)\n'
        r'(?P=ind)fi\n'
        r'(?P<sed>(?P=ind)sed -i [^\n]*)\n'
    )
    def _repl(m):
        ind = m.group('ind')
        return (
            f"{ind}if [ ! -f {m.group('path')} ]; then\n"
            f"{m.group('echo')}\n"
            f"{ind}else\n"
            f"{m.group('sed')}\n"
            f"{ind}fi\n"
        )
    new, n = old.subn(_repl, src, count=1)
    if n:
        return new
    already = re.compile(
        r'(?m)^[ \t]*echo "WARNING: ' + re.escape(warning) + r'"[^\n]*\n[ \t]*else\n'
    )
    if already.search(src):
        return src
    if f'WARNING: {warning}' in src:
        print(f"error: unrecognized '{warning}' block; upstream plugin changed?", file=sys.stderr)
        sys.exit(1)
    return src

src = close_cache_block(src, 'immodules.cache file is missing')
src = close_cache_block(src, 'loaders.cache file is missing')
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
if '[ -d "$directory" ] || continue' not in src:
    src = src.replace(
        'for directory in "${PATCH_ARRAY[@]}"; do\n',
        'for directory in "${PATCH_ARRAY[@]}"; do\n    [ -d "$directory" ] || continue\n',
        1,
    )
# Never ship the build host's libwayland-*. The bundled Ubuntu copy is older
# than the host Mesa EGL platform expects, and WebKitWebProcess aborts on Arch
# with "Could not create default EGL display: EGL_BAD_PARAMETER". The host's
# libwayland always matches the host's compositor and Mesa. See G47.
# The strip walks the whole AppDir: on ubuntu-26.04 runners the fixed
# usr/lib*/ globs missed a copy and the release check failed (run 44394941423).
old_strip = (
    '\n# gitmoire: strip bundled libwayland (use the host\'s, see DECISIONS.md G47)\n'
    'rm -f "$APPDIR"/usr/lib*/libwayland-*.so* "$APPDIR"/usr/lib/*-linux-gnu/libwayland-*.so*\n'
)
src = src.replace(old_strip, '')
old_strip_v2 = (
    '\n# gitmoire: strip bundled libwayland v2 (use the host\'s, see DECISIONS.md G47)\n'
    'find "$APPDIR" \\( -type f -o -type l \\) -name \'libwayland-*.so*\' -print -delete\n'
)
src = src.replace(old_strip_v2, '')
if 'gitmoire: strip bundled libwayland v3' not in src:
    src += '''
# gitmoire: strip bundled libwayland v3 (use the host's, see DECISIONS.md G47)
find "$APPDIR" \\( -type f -o -type l \\) -name 'libwayland-*.so*' -print -delete || true
'''
# Catalog testers run the AppImage as an unprivileged user: a launcher cached
# with mode 0770 (or root-owned files) fails with "AppRun.wrapped: Permission
# denied". Make the whole AppDir world-readable/executable before it is packed.
#
# The block must never leave a non-zero status behind: it is the last thing the
# plugin runs, so a trailing `[ -e x ] && chmod x` that finds no AppRun.wrapped
# made the whole plugin exit 1 and linuxdeploy fail with `failed to run
# linuxdeploy`. Hence the explicit `if`s and the closing `true`.
old_perm = (
    '\n# gitmoire: world-readable AppDir (AppRun.wrapped must be executable for everyone)\n'
    'chmod -R a+rX "$APPDIR"\n'
    'for launcher in "$APPDIR/AppRun" "$APPDIR/AppRun.wrapped"; do\n'
    '    [ -e "$launcher" ] && chmod a+rx "$launcher"\n'
    'done\n'
)
src = src.replace(old_perm, '')
old_perm_v2 = (
    '\n# gitmoire: world-readable AppDir v2 (AppRun.wrapped must be executable for everyone)\n'
    'chmod -R a+rX "$APPDIR" || true\n'
    'for launcher in "$APPDIR/AppRun" "$APPDIR/AppRun.wrapped"; do\n'
    '    if [ -e "$launcher" ]; then chmod a+rx "$launcher" || true; fi\n'
    'done\n'
    'true\n'
)
src = src.replace(old_perm_v2, '')
if 'gitmoire: world-readable AppDir v3' not in src:
    src += '''
# gitmoire: world-readable AppDir v3 (AppRun.wrapped must be executable for everyone)
find "$APPDIR" -type d -exec chmod a+rx {} + 2>/dev/null || true
find "$APPDIR" -type f -exec chmod a+r {} + 2>/dev/null || true
for launcher in "$APPDIR/AppRun" "$APPDIR/AppRun.wrapped"; do
    if [ -e "$launcher" ]; then chmod a+rx "$launcher" || true; fi
done
true
'''
if src != orig:
    open(path, "w").write(src)
    print("patched linuxdeploy-plugin-gtk.sh")
EOF
# Never install a plugin that bash cannot parse: an unclosed block fails the
# whole linuxdeploy step with a cryptic error far away from this script.
bash -n "$tmp" || { echo "error: patched plugin failed 'bash -n'; cache left untouched" >&2; exit 1; }
mv "$tmp" "$plugin"
chmod +x "$plugin"
trap - EXIT
