<p align="center">
  <img src="src-tauri/icons/icon.png" width="96" alt="gitmoire" />
</p>

<h1 align="center">gitmoire</h1>

<p align="center">
  <b>Git, with a little dark magic.</b> Your 1 GB Electron client called — it's embarrassed.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-8C15F9.svg" /></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-374151.svg" />
  <img alt="Size" src="https://img.shields.io/badge/size-14_MB_dmg-8C15F9.svg" />
  <a href="https://gitmoire.app/"><img alt="Website" src="https://img.shields.io/badge/website-gitmoire.app-8C15F9.svg" /></a>
</p>

---

<p align="center">
  <img src="docs/assets/demo.webp" alt="gitmoire trailer: the commit graph, agents, battleplans, diffs, AI commits, conflict resolution and themes" width="920" />
</p>

Look, I'm going to be honest with you: every Git client I tried was a website wearing a trench coat. Slow to open, a gigabyte on disk, and a login screen before I could even commit a typo fix. Insulting.

So I built gitmoire. It's **14 MB**. It opens instantly. No account, no telemetry, no cloud, no upsell popup begging you to go Pro. Just the 25 things you actually do in Git every day, executed so well you'll wonder what the other guys were doing with all that RAM.

Free. MIT. Yours.

## Why gitmoire?

- **Tiny, because I respect your SSD.** 14 MB universal `.dmg`, ~28 MB installed. GitKraken needs ~1 GB. Do the math, I'll wait.
- **Fast, because it's native.** Git runs on Rust + libgit2, not a pile of shell scripts. 100k commits scroll like 50.
- **Focused, because I have taste.** If GitKraken ships 100 features, I ship the best 25. No plugin marketplace, no AI slop dashboard.
- **Yours, because obviously.** Identity profiles live in your repo config, never your global gitconfig. Your tokens live in your OS keyring. Nothing phones home — there's literally nothing to phone home *to*.

## How it works

```mermaid
flowchart LR
    UI[React 18 + Tailwind<br/>graph, diffs, conflicts] --> IPC[Typed IPC bridge]
    IPC --> Engine[Rust engine<br/>libgit2, no shell-outs]
    Engine --> Repo[(Your repo<br/>on disk)]
    Engine --> Creds[Keyring + SSH agent<br/>+ git credentials]
    UI -.-> Demo[Demo mode<br/>synthetic 400-commit repo]
```

Three layers, zero magic: a React frontend you'd actually enjoy, one typed IPC boundary (`core/ipc.ts` — the *only* place that talks to native code), and a Rust engine doing real git. Open it in a browser and it runs on a demo repo without Rust at all. That's how confident I am in the UI.

## What it does (the good stuff)

**The graph.** Virtualized. Drag a branch onto another to merge or rebase — merges default to real no-ff merge commits. Ref chips fold politely. Paste a hash, it jumps. Picked the wrong branch? ⌘Z. You're welcome.

**Conflicts you can read.** Both sides + line numbers. One checkbox takes a whole side, hover-plus takes one line, and the result pane is a live editor. Nothing touches your files until *you* hit Mark resolved.

**Worktrees.** Second checkout in a sibling folder for the hotfix (or your AI agent) while your real work sits untouched. Sidebar lists them, each gets its own tab.

**Working copy.** Stage files, hunks, or single lines. Commit, amend, revert, reset, interactive rebase, cherry-pick one or fifty, stash (even partial), tags, submodules. Inline/split diffs with word highlights, minimap, image diffs, file history, blame, and a terminal per repo.

**Remotes + forge.** Fetch/pull/push over SSH or tokens, multiple accounts per host. PRs for GitHub, GitLab, Bitbucket: list, checkout, create, pick reviewers. Signing? Reads your git config and just works. Zero settings screens about it, as nature intended.

**AI, if you want it (opt-in, obviously).** Commit messages, conflict explanations, staged reviews, PR descriptions — via *your* Claude Code / Codex / Gemini / OpenCode CLI, or an API key, or local Ollama. Requests go straight to your provider. Every run has a Stop button, because I don't trust robots either.

**Keyboard-first.** ⌘P palette for everything, single-key flow (`F` fetch, `P` push, `C` commit…), Esc closes exactly one thing. Mouse users tolerated.

## What I left out (on purpose, don't @ me)

- **Telemetry / accounts / cloud.** Nothing to sign up for, nothing tracking you.
- **Plugin marketplace.** Not yet. The palette, sidebar, and inspector are already list-driven, so… eventually. Maybe.

## Install

From the [releases page](https://github.com/dark-magic-studios/gitmoire-releases/releases), or copy-paste like an adult. Pinned to the current release — bump the version if a newer one is out.

```bash
# macOS with Homebrew (handles the Gatekeeper flag for you)
brew install --cask dark-magic-studios/tap/gitmoire

# macOS, direct download
curl -L https://github.com/dark-magic-studios/gitmoire-releases/releases/download/v0.2.0/gitmoire_0.2.0_universal.dmg -o ~/Downloads/gitmoire.dmg && xattr -cr ~/Downloads/gitmoire.dmg && open ~/Downloads/gitmoire.dmg

# Windows (PowerShell)
curl -L https://github.com/dark-magic-studios/gitmoire-releases/releases/download/v0.2.0/gitmoire_0.2.0_x64-setup.exe -o "$env:TEMP\gitmoire-setup.exe"; Start-Process "$env:TEMP\gitmoire-setup.exe"

# Linux (AppImage)
curl -L https://github.com/dark-magic-studios/gitmoire-releases/releases/download/v0.2.0/gitmoire_0.2.0_amd64.AppImage -o ~/Downloads/gitmoire.AppImage && chmod +x ~/Downloads/gitmoire.AppImage && ~/Downloads/gitmoire.AppImage
# Optional permanent install so the bare name works: move it to
# ~/.local/share/appimages/gitmoire.AppImage and symlink it into ~/.local/bin.
# Run with an explicit path (./ or absolute) otherwise — a bare filename with
# no PATH entry is intercepted by mise's command-not-found handler on zsh
# machines ("not a valid shim"). Never run `mise use gitmoire.AppImage`.
```

Unsigned builds, so your OS asks once: macOS → System Settings → Privacy & Security → Open Anyway. Windows SmartScreen → More info → Run anyway. Linux needs WebKitGTK 4.1 + libssl (you almost certainly have them). After that the app updates itself with signature-verified releases. Full walkthrough: [getting started](https://gitmoire.app/docs/getting-started/).

## Build from source

You need Node 20+, pnpm 10+, stable Rust, and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm tauri:dev      # full desktop app, hot reload both sides
```

Just want to poke the UI? No Rust needed:

```bash
pnpm dev            # http://localhost:1420 — runs on a synthetic demo repo
```

Tests (I actually run these, unlike some people):

```bash
pnpm typecheck
pnpm test                                       # vitest unit tests
pnpm test:e2e                                   # Playwright against demo mode
cd src-tauri && cargo test         # Rust engine vs real temp repos
```

Quit the running app before `pnpm tauri:build` or the `.dmg` bundler gets cranky. Export your signing key if you want the updater artifacts, otherwise the `.app` still builds fine.

## Repo layout

| Path | Contents |
| --- | --- |
| `src` + `src-tauri` | Tauri v2 app — React frontend + Rust engine |
| `packages/core` | Pure domain: graph layout, word diff, conflicts, forge + AI adapters |
| `packages/design-system` | Tokens, Tailwind preset, UI primitives |
| `docs` | Architecture, development, distribution, roadmap |
| `tests` | Unit + e2e |

Details in [docs/Architecture.md](docs/Architecture.md). Bugs and ideas in [issues](https://github.com/dark-magic-studios/gitmoire/issues) — I read them all, I just don't always agree.

## Support

If gitmoire saves you a gigabyte and a headache, buy me a coffee.

<a href="https://www.buymeacoffee.com/davidmorais"><img src="https://img.buymeacoffee.com/button-api/?text=Buy%20me%20a%20coffee&emoji=%E2%98%95&slug=davidmorais&button_colour=40DCA5&font_colour=ffffff&font_family=Lato&outline_colour=000000&coffee_colour=FFDD00" alt="Buy me a coffee" /></a>

## License

MIT. Go build something.
