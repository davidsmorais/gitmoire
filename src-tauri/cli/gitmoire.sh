#!/bin/sh
# gitmoire-cli
set -e
APP=@APP@
KIND=@KIND@

usage() {
  cat <<'EOF'
@HELP@
EOF
}

resolve() {
  target=$1
  if [ ! -e "$target" ]; then
    echo "gitmoire: $target: no such file or directory" >&2
    exit 1
  fi
  if [ -d "$target" ]; then
    (cd "$target" && pwd)
  else
    echo "$(cd "$(dirname "$target")" && pwd)/$(basename "$target")"
  fi
}

launch_open() {
  abs=$1
  if [ "$KIND" = "app" ]; then
    open -a "$APP" "$abs"
  else
    nohup "$APP" --open "$abs" >/dev/null 2>&1 &
  fi
}

launch_clone() {
  url=$1
  branch=$2
  cwd=$(pwd)
  if [ "$KIND" = "app" ]; then
    if [ -n "$branch" ]; then
      open -n -a "$APP" --args --clone "$url" --into "$cwd" --branch "$branch"
    else
      open -n -a "$APP" --args --clone "$url" --into "$cwd"
    fi
  else
    if [ -n "$branch" ]; then
      nohup "$APP" --clone "$url" --into "$cwd" --branch "$branch" >/dev/null 2>&1 &
    else
      nohup "$APP" --clone "$url" --into "$cwd" >/dev/null 2>&1 &
    fi
  fi
}

wizard_bin() {
  if [ "$KIND" = "app" ]; then
    printf '%s' "$APP/Contents/MacOS/gitmoire"
  else
    printf '%s' "$APP"
  fi
}

run_headless() {
  verb=$1
  shift
  bin=$(wizard_bin)
  exec "$bin" _wizard "$verb" "$@"
}

wizard_simple() {
  verb=$1
  shift
  gui=
  path=
  help=
  has_prefix=
  prefix=
  no_prefix=
  dry_run=
  force=
  staged_only=
  unstaged_only=
  merged_only=
  include_remote=
  while [ $# -gt 0 ]; do
    case "$1" in
      -h|--help)
        help=1
        shift
        ;;
      --gui)
        gui=1
        shift
        ;;
      --prefix)
        if [ "$verb" != "commit" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        if [ -z "$2" ]; then
          echo "gitmoire: $verb: missing value after --prefix" >&2
          usage >&2
          exit 1
        fi
        has_prefix=1
        prefix=$2
        shift 2
        ;;
      --no-prefix)
        if [ "$verb" != "commit" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        no_prefix=1
        shift
        ;;
      --force)
        if [ "$verb" != "yolo" ] && [ "$verb" != "discard" ] && [ "$verb" != "cleanup" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        force=1
        shift
        ;;
      --dry-run)
        if [ "$verb" != "commit" ] && [ "$verb" != "yolo" ] && [ "$verb" != "discard" ] && [ "$verb" != "cleanup" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        dry_run=1
        shift
        ;;
      --staged-only)
        if [ "$verb" != "discard" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        staged_only=1
        shift
        ;;
      --unstaged-only)
        if [ "$verb" != "discard" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        unstaged_only=1
        shift
        ;;
      --merged-only)
        if [ "$verb" != "cleanup" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        merged_only=1
        shift
        ;;
      --include-remote)
        if [ "$verb" != "cleanup" ]; then
          echo "gitmoire: $verb: unknown option: $1" >&2
          usage >&2
          exit 1
        fi
        include_remote=1
        shift
        ;;
      -*)
        echo "gitmoire: $verb: unknown option: $1" >&2
        usage >&2
        exit 1
        ;;
      *)
        if [ -n "$path" ]; then
          echo "gitmoire: $verb: too many arguments" >&2
          usage >&2
          exit 1
        fi
        path=$1
        shift
        ;;
    esac
  done
  if [ -n "$help" ]; then
    usage
    exit 0
  fi
  if [ -n "$gui" ]; then
    if [ -n "$path" ]; then
      abs=$(resolve "$path") || exit 1
      launch_open "$abs"
    else
      launch_open "$(pwd)"
    fi
    exit 0
  fi
  if [ -n "$path" ]; then
    abs=$(resolve "$path") || exit 1
  else
    abs=$(pwd)
  fi
  set -- "$verb" "$abs"
  [ -n "$dry_run" ] && set -- "$@" --dry-run
  [ -n "$force" ] && set -- "$@" --force
  [ -n "$staged_only" ] && set -- "$@" --staged-only
  [ -n "$unstaged_only" ] && set -- "$@" --unstaged-only
  [ -n "$merged_only" ] && set -- "$@" --merged-only
  [ -n "$include_remote" ] && set -- "$@" --include-remote
  [ -n "$no_prefix" ] && set -- "$@" --no-prefix
  [ "$has_prefix" = 1 ] && set -- "$@" --prefix "$prefix"
  verb=$1
  shift
  run_headless "$verb" "$@"
}

if [ $# -eq 0 ]; then
  launch_open "$(pwd)"
  exit 0
fi

case "$1" in
  -h|--help|help)
    usage
    exit 0
    ;;
  open)
    if [ -n "$2" ]; then
      case "$2" in
        -h|--help)
          usage
          exit 0
          ;;
      esac
      abs=$(resolve "$2") || exit 1
      launch_open "$abs"
    else
      launch_open "$(pwd)"
    fi
    exit 0
    ;;
  clone)
    shift
    branch=
    url=
    while [ $# -gt 0 ]; do
      case "$1" in
        -b|--branch)
          if [ -z "$2" ]; then
            echo "gitmoire: clone: missing branch after $1" >&2
            exit 1
          fi
          branch=$2
          shift 2
          ;;
        -h|--help)
          usage
          exit 0
          ;;
        -*)
          echo "gitmoire: unknown option: $1" >&2
          usage >&2
          exit 1
          ;;
        *)
          url=$1
          shift
          ;;
      esac
    done
    if [ -z "$url" ]; then
      echo "gitmoire: clone: missing url or owner/repo" >&2
      usage >&2
      exit 1
    fi
    launch_clone "$url" "$branch"
    exit 0
    ;;
  commit|yolo|discard|cleanup)
    verb=$1
    shift
    wizard_simple "$verb" "$@"
    ;;
  worktree)
    shift
    for wt in "$@"; do
      case "$wt" in
        -h|--help)
          usage
          exit 0
          ;;
      esac
    done
    for wt in "$@"; do
      if [ "$wt" = "--gui" ]; then
        launch_open "$(pwd)"
        exit 0
      fi
    done
    run_headless worktree "$@"
    ;;
  agent)
    shift
    bin=$(wizard_bin)
    exec "$bin" _agent "$@"
    ;;
  -*)
    echo "gitmoire: unknown option: $1" >&2
    usage >&2
    exit 1
    ;;
  *)
    abs=$(resolve "$1") || exit 1
    launch_open "$abs"
    exit 0
    ;;
esac
