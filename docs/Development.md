# Development Guide

## Prerequisites

- Node 20+ and pnpm 10+ (`corepack enable` — the repo pins the exact version via `packageManager`)
- Rust stable via [rustup](https://rustup.rs)
- Tauri v2 system dependencies — see the [official list](https://v2.tauri.app/start/prerequisites/):
  - **macOS**: Xcode command line tools
  - **Linux**: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf libssl-dev libdbus-1-dev`
  - **Windows**: WebView2 (preinstalled on Win 11), MSVC build tools

## Everyday commands

| Command | What it does |
| --- | --- |
| `pnpm install` | install all workspace deps |
| `pnpm icons` | generate placeholder app icons (required once before `tauri dev`) |
| `pnpm tauri:dev` | run the full desktop app (Vite + Rust, hot reload both sides) |
| `pnpm dev` | frontend only, in the browser, on the built-in **demo dataset** |
| `pnpm typecheck` | TypeScript across all packages |
| `pnpm test` / `pnpm test:watch` | unit tests (Vitest) |
| `pnpm test:e2e` | Playwright against demo mode |
| `cd src-tauri && cargo test` | git engine integration tests (real temp repos) |
| `pnpm tauri:build` | production bundles (.dmg/.msi/.deb/.AppImage) |
| `pnpm release:patch` | release-it: bump, changelog, tag, push; CI creates the draft GitHub release and uploads all platforms |
| `pnpm release:build` / `pnpm release:upload` / `pnpm release:local` | build and/or upload bundles from this machine |
| `pnpm release:publish` | mark the current version's GitHub release non-draft |
| `pnpm release:mac` | build, then open the folder containing the .dmg |
| `pnpm install:mac` | copy the built gitmoire.app into /Applications and launch it |
| `pnpm website` | dev-server the marketing site (http://localhost:4321/) |
| `pnpm website:build` / `pnpm website:preview` | build / preview the static site |
| `pnpm website:images` | regenerate WebP screenshots + og.png from `docs/assets` |

## Demo mode

`src/core/ipc.ts` detects whether it runs inside Tauri. Outside (plain browser), every command is answered by `src/core/demo.ts` — a deterministic 400-commit synthetic repository with branches, merges, a dirty working copy and a conflict sample. Use it for all UI work; it is also what CI's Playwright job tests.

## Continuous integration

Source checks run in [CI](../.github/workflows/ci.yml) on pull requests and pushes to `master`: TypeScript typechecking, Vitest, the frontend build, Chromium demo tests and Rust tests on Linux, macOS and Windows. Desktop packaging and publishing use separate release workflows in this repository.

## Bug report diagnostics

Open **Settings → Copy diagnostics** or search the command palette for **Copy diagnostics**. The report includes the gitmoire, OS, git2 and libgit2 versions and up to 30 recent engine error categories and codes. Error messages, paths, repository contents and credentials are not collected. gitmoire rotates the log locally in its app config directory and does not upload diagnostics; you choose whether to paste the report into a bug issue.

## Working on the Rust engine

The engine lives in `src-tauri/src/core/`, one module per domain area. Conventions:

- Commands (`commands.rs`) stay thin — parse args, call `core::*`, return serde types.
- Everything blocking goes through the `blocking()` helper (`spawn_blocking`).
- Every operation that can leave the repo mid-state (merge, rebase, cherry-pick) returns an `OpOutcome` with `status: "conflicts"` rather than an error.
- Add integration coverage in `tests/git_engine.rs` for every new engine function — tests create real repositories in a temp dir.

## Adding an AI provider

1. Implement the adapter in `packages/core/src/ai/providers.ts` (one function, ~40 lines).
2. Register it in `createAiProvider` and `AI_PROVIDER_PRESETS`.
3. Done — settings UI, capabilities and transport pick it up automatically.

Installed AI-CLI agents (Claude Code, Codex, Gemini CLI, OpenCode) follow a different
path: add the agent's argv/stdin shape in `packages/core/src/ai/cliAgents.ts` and its
binary to the allowlist in `src-tauri/src/ai_cli.rs`.

## Release

Tag `v*` and push. This repo's `build-release.yml` checks the ref out, builds macOS (universal), Windows and Linux bundles, signs the updater artifacts and creates a draft GitHub release here with notes from the changelog section. When the run is green, publish the draft: `gh release edit vX.Y.Z --draft=false`. See [Distribution](Distribution.md) and [RELEASING](../RELEASING.md) for the full flow.
