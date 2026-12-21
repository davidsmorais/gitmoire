<p align="center">
  <img src="src-tauri/icons/icon.png" width="96" alt="gitmoire" />
</p>

<h1 align="center">gitmoire</h1>

<p align="center">
  <b>Git, with a little dark magic.</b><br/>
  A 14 MB grimoire for your repositories, and a war room for your coding agents.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-8C15F9.svg" /></a>
  <img alt="Platforms" src="https://img.shields.io/badge/platform-macOS%20%7C%20Windows%20%7C%20Linux-374151.svg" />
  <img alt="Size" src="https://img.shields.io/badge/size-14_MB-8C15F9.svg" />
  <a href="https://gitmoire.app/"><img alt="Website" src="https://img.shields.io/badge/website-gitmoire.app-8C15F9.svg" /></a>
  <a href="https://github.com/davidsmorais/gitmoire"><img alt="GitHub" src="https://img.shields.io/badge/github-davidsmorais%2Fgitmoire-374151.svg" /></a>
  <a href="https://github.com/davidsmorais/gitmoire/issues"><img alt="Issues" src="https://img.shields.io/badge/issues-report%20a%20bug-8C15F9.svg" /></a>
</p>

---

<p align="center">
  <img src="docs/assets/demo.webp" alt="gitmoire trailer: the commit graph, agents, battleplans, diffs, AI commits, conflict resolution and themes" width="920" />
</p>

Your history is a tangle. Branches, conflicts, chaos. And now there are four AI agents in four terminals, each one sure it's on the right branch.

gitmoire is the circle you draw around all of it. A native desktop Git client, Rust and libgit2 underneath, that opens instantly, weighs 14 MB, and asks for no account. It reads your repository like a book, then lets you summon agents into it, each bound to its own worktree, and watch them work.

No telemetry. No cloud. Nothing phones home, because there is no home to phone. MIT, and now open source.

## Summon your agents

<p align="center">
  <img src="docs/assets/agents.webp" alt="The Agents view: a Claude Code session running in its own tab beside the repository, worktree and working changes sidebar" width="920" />
</p>

The **Agents** view is a second home beside your repositories: a terminal deck built for coding agents.

- **Any CLI you already trust.** Claude Code, Codex, Gemini, OpenCode, Cursor and Antigravity are detected on your machine, wearing their house colours. Add your own commands, give each a colour, an icon and an `Alt+Shift+1…9` summoning key.
- **A worktree per agent.** Tick *Run in a new worktree* and the agent gets its own checkout on an `agent/<name>-xxxx` branch, so nothing it does touches the branch you're standing on.
- **They report back.** Every session carries a live badge (*needs you*, *blocked*, *done*, *exited*), and up to two live agent tabs ride along in the graph toolbar so you can return without leaving your commits.
- **The repository stays in reach.** The sidebar shows the selected repo's worktrees, history and working changes. Stage, commit, discard or split changes into atomic commits without leaving the deck.
- **Split the circle.** `Ctrl+Shift+D` puts a fresh shell beside any agent. `Ctrl+T` opens a new tab page with agent, terminal and orchestrator cards. `Alt+A` gets you here from anywhere, even from inside a terminal.
- **Familiars with faces.** Every agent wears a seeded wizard avatar (hat, staff, cape and all), built in Settings → AI. Prefer an emoji? Also fine.

### Command a battleplan

<p align="center">
  <img src="docs/assets/orchestrator.webp" alt="The Orchestrator dialog: pick an issue or describe a task, then choose a provider and model for the orchestrator, planner, worker, reviewer and fixer roles" width="920" />
</p>

Describe a task, or hand over a Linear or forge issue, and the **Orchestrator** questions you, then draws a battleplan. Approve it and gitmoire deploys one agent per step, each in its own worktree, side by side in a grid of up to four panes.

Five roles, each with its own CLI and model: **orchestrator**, **planner**, **worker**, **reviewer** and **fixer**. Send the refactor to a strong model and the typo fixes to a cheap one. Agents talk to each other through the `gitmoire agent` command (start, notify, inbox, wait, plan, status), so the ritual works the same in any terminal.

### Let an agent read the diff

Point an installed agent at your working changes, a branch range or a pull request. Findings arrive as inline draft comments with a severity, editable bodies and optional suggestions. Nothing leaves your machine until you press **Post review**.

## Read the stars

<p align="center">
  <img src="docs/assets/stats.webp" alt="The Stats page: commit totals, streaks, a year-long activity heatmap, weekday and time-of-day patterns, top repositories, top languages and agent usage" width="920" />
</p>

The **Stats** tab reads your history like an almanac.

- **Repo view.** Commit, contributor and line totals, a year-long heatmap, busiest weekdays and hours, and every author's lines added and removed.
- **Global view.** You, across every recent repository: commits, longest and current streak, the shortest gap between two of your commits, top repositories and languages. Identity aliases fold your other emails in.
- **Agent usage, measured.** Every orchestrated run is logged with its outcome and duration: runs per day, per agent, per repository and per run type. Find out which CLI earns its keep.
- **Fast after the first pass.** Each repository gets its own SQLite index keyed on `HEAD`, built incrementally. A 4,400-commit clone indexes once in about 70 seconds and reopens in 18 ms.
- **Take it with you.** Export any view as a PNG card in your theme (landscape, square or portrait), or as JSON or CSV.

<p align="center">
  <img src="docs/assets/wrapped.webp" alt="Repo Wrapped: a shareable 'My year in commits' card with commits, longest streak, busiest day and hour, and top languages, with privacy toggles" width="920" />
</p>

**Repo Wrapped** turns a year into shareable recap cards: commits, longest streak, busiest day and hour, top languages, most-touched files, biggest commit and agent runs. Privacy toggles hide repo names, file paths and emails before anything is saved.

## The rest of the grimoire

<p align="center">
  <img src="docs/assets/graph.webp" alt="The repository view: sidebar with branches, agents, worktrees and pull requests; the virtualized commit graph; and the working copy with conflicts and staging" width="920" />
</p>

**Command the graph.** Virtualized, so 100k commits scroll like 50. Drag a branch onto another to merge or rebase. Paste a hash and it jumps. Bisect, reflog restore, stashes and WIP live right on the graph, and `⌘Z` undoes the merge you regret.

**See every change.** Stage files, hunks or single lines. Inline and split diffs with word highlights, a minimap, image diffs, blame and file history. Pick hunks old-or-new like a playlist.

**Banish conflicts.** Both sides with line numbers and a live result editor. Ask the AI for a resolution per hunk, then accept, edit or discard it. Nothing touches your files until you mark it resolved.

**AI does the grunt work (if you ask).** Commit messages, atomic-commit splits, PR descriptions and conflict explanations through *your* installed CLI, an API key, or local Ollama. Requests go straight to your provider, and every run has a Stop button.

**Remotes and forges.** SSH or tokens, many accounts per host, tokens in your OS keyring. Pull requests and issues for GitHub, GitLab, Bitbucket Cloud and Server, and Azure DevOps. Signing reads your git config and just works.

**Speak, and it obeys.** The palette for everything (`⌘P`/`Ctrl+K`), single keys for the daily flow (`F` fetch, `L` pull, `C` commit) plus `Ctrl+P` push and `Ctrl+A` stage-all, and your own custom commands in the palette. The `gitmo` CLI runs commit, yolo, discard and cleanup as headless wizards that work over SSH.

**Dress it in shadow.** Sixteen themes (Grimoire, Synthwave, Dracula, Frankenstein, Phosphor, Magenta and more), with your own accent on top.

## What's coming

gitmoire is open source now, and the backlog is open with it. Next on the altar:

- **AI rebase assist.** An agent proposes the interactive-rebase todo, and you get a revertible preview before anything moves.
- **A worktree per pull request.** Check out any PR, fork PRs included, into its own worktree with an agent already inside, straight from the PR list or detail view.
- **difftool and mergetool.** `gitmo difftool` and `gitmo mergetool`, so `git` itself can hand diffs and conflicts to gitmoire.
- **A plugin host.** Extension points for palette commands, sidebar sections and inspector tabs, plus custom actions imported from a repository file behind a trust prompt.
- **Multi-repo workspaces**, and commit-graph file support for instant cold opens on huge repositories.
- **Hooks everywhere.** Push and fetch hooks running alongside the commit hooks that already do.
- **Package rename.** `@darkmagicstudios/*` becomes `@gitmoire/*`.

Want one sooner, or have a spell of your own? Open an [issue](https://github.com/davidsmorais/gitmoire/issues) or read [docs/Contributing.md](docs/Contributing.md). The full roadmap lives in [docs/Roadmap.md](docs/Roadmap.md).

## What stays out of the circle

- **Telemetry, accounts and cloud.** Nothing to sign up for, nothing tracking you.
- **Enterprise admin tooling and CI dashboards.** Your forge already does those well.

## Install

Grab the latest build from the [releases page](https://github.com/davidsmorais/gitmoire/releases/latest): a universal `.dmg` for macOS, an `-setup.exe` for Windows, or an `.AppImage` for Linux. On macOS, Homebrew handles the Gatekeeper flag for you:

```bash
brew install --cask dark-magic-studios/tap/gitmoire
```

The builds are unsigned, so your OS asks once. On macOS, go to System Settings → Privacy & Security → Open Anyway. On Windows, click SmartScreen → More info → Run anyway. Linux needs WebKitGTK 4.1 and libssl, which you almost certainly have. After that, the app updates itself with signature-verified releases. Full walkthrough: [docs/Getting-Started.md](docs/Getting-Started.md).

## Build from source

You need Node 20+, pnpm 10+, stable Rust, and the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install
pnpm tauri:dev      # full desktop app, hot reload on both sides
```

Only want to poke at the UI? No Rust needed:

```bash
pnpm dev            # http://localhost:1420 — runs on a synthetic demo repo
```

Tests:

```bash
pnpm typecheck
pnpm test                     # vitest unit tests
pnpm test:e2e                 # Playwright against demo mode
cd src-tauri && cargo test    # Rust engine against real temp repos
```

Quit the running app before `pnpm tauri:build`, or the `.dmg` bundler gets cranky.

## How it works

```mermaid
flowchart LR
    UI[React + Tailwind<br/>graph, diffs, agents, stats] --> IPC[Typed IPC bridge]
    IPC --> Engine[Rust engine<br/>libgit2, PTYs, SQLite stats index]
    Engine --> Repo[(Your repo<br/>on disk)]
    Engine --> Creds[Keyring + SSH agent<br/>+ git credentials]
    Engine --> Agents[Your AI CLIs<br/>one worktree each]
    UI -.-> Demo[Demo mode<br/>synthetic repo, no Rust]
```

| Path | Contents |
| --- | --- |
| `src` + `src-tauri` | Tauri v2 app: React frontend + Rust engine |
| `packages/core` | Pure domain: graph layout, word diff, conflicts, forge + AI adapters |
| `packages/design-system` | Tokens, Tailwind preset, UI primitives |
| `packages/dark-magic-avatars` | The wizard avatars, also published to npm |
| `docs` | Architecture, development, distribution, roadmap |
| `tests` | Unit + e2e |

Details in [docs/Architecture.md](docs/Architecture.md), conventions in [AGENTS.md](AGENTS.md), hard-won lessons in [DECISIONS.md](DECISIONS.md).

## Support

If gitmoire saves you a gigabyte and a headache, buy me a coffee.

<a href="https://www.buymeacoffee.com/davidmorais"><img src="https://img.buymeacoffee.com/button-api/?text=Buy%20me%20a%20coffee&emoji=%E2%98%95&slug=davidmorais&button_colour=40DCA5&font_colour=ffffff&font_family=Lato&outline_colour=000000&coffee_colour=FFDD00" alt="Buy me a coffee" /></a>

## Source and issues

The code lives at [github.com/davidsmorais/gitmoire](https://github.com/davidsmorais/gitmoire). Found a bug or want a spell added? Open an [issue](https://github.com/davidsmorais/gitmoire/issues).

## License

MIT. Go build something. Forked from an MIT-licensed project; see [LICENSE](LICENSE).
