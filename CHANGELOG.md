# Changelog

All notable changes to gitmoire are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]


## [1.3.0] — 2026-12-28

### ✨ Improvements

- **One Issues panel for Linear and TASKS.md.** A unified task adapter (DMS-583, slice 1) feeds a sidebar Tasks panel with search and status filtering. Linear issues and a repo-root `TASKS.md` show side by side, and any task can start a branch through the shared branch mapping (`{id}-{slug}` by default). Missing `TASKS.md` files and disconnected providers say why, instead of failing silently.
- **Linear write-back, opt-in.** With the new setting on, starting work from a Linear issue moves it to your team's in-progress state, the branch-to-issue mapping is remembered, and created pull requests link back to the issue. Failures surface as a toast and never block the work (DMS-576).
- **Gitea, Forgejo and Codeberg are first-class forges (DMS-574).** Pull requests, issues, checks, avatars and inline review comments work against `codeberg.org`, hosted Forgejo/Gitea instances and self-hosted servers through the Gitea API v1, with host-scoped token injection. HTTPS remotes never fall back to plain HTTP, so tokens are not sent in cleartext after a TLS failure.
- **Graph search digs deeper.** The graph find bar gains sliders for a path filter, a content (pickaxe) search over added/removed lines — plain text or regex — and a date range, on top of message and author. A newer search cancels the walk still running, cheap filters run first, and results stay capped as before (DMS-572).
- **Signed commits wear a shield.** Commits carrying a signature show a subtle shield on graph rows and a badge in the inspector; verification runs lazily, on demand, per commit, instead of spawning gpg/ssh for every row during graph hydration (DMS-569).
- **Pull request badges on branches.** Open PRs already cached by the forge session appear as `#n` badges on sidebar branch rows and graph ref chips, matched by head branch with no extra network calls. Clicking a badge opens the pull request (DMS-573).
- **Squash merge, undoable.** Merge now offers squash from the merge picker and the graph drag menu: the combined tree is staged, the commit message is prefilled, no merge commit is created, and the squash can be undone or aborted — aborting snapshots your post-squash edits first (DMS-566).
- **Interactive rebase can stop at `edit`.** The rebase plan gains an edit stop with gitmoire-owned pause state: resolve or amend the commit, then continue or abort, with undo recorded only when the rebase finishes cleanly (DMS-567).
- **The conflict resolver shows the base.** Text conflicts gain an optional Base panel with the stage-1 ancestor text, and say why when there is no usable base (binary, too large, not valid UTF-8) instead of showing nothing (DMS-568).
- **Force push negotiates a lease.** Force-pushing compares the live remote tip against your tracking ref before and during the push, and refuses when the remote moved underneath you. The confirm dialog offers lease-checked force push or force anyway (DMS-565).
- **Discards can be undone.** Discarding changes (including in Agents) now records a Time Machine snapshot, so `Ctrl/Cmd+Z` brings the discarded work back. Redo stays unavailable for discards (DMS-564).
- **Tags sort by version and delete remotely.** The tag list is semver-aware descending (`v1.10.0` above `v1.9.0`), and the tag menu gains a confirmed "Delete from remote" that picks `origin` or asks when several remotes exist (DMS-571).
- **Cloning goes shallow, submodules get a lifecycle.** The clone dialog takes a depth and a recurse-submodules option; submodules can be added, initialized and removed from the sidebar, with local/`file://` URLs only ever getting the file-protocol allowance network remotes are denied (DMS-570).
- **Your window remembers itself.** Size, position and maximized state persist across launches and are clamped back onto a connected monitor — titlebar strip usable — when the saved screen is gone (DMS-578). The orchestration log behind agent tabs now rotates, mirrors per run and purges finished runs, so long-running agent sessions stop growing it without bound (DMS-577).
- **OpenCode restarts itself after updating.** When an OpenCode agent tab exits to apply a self-update, gitmoire detects the post-update epilogue and relaunches the same spawn once, so the tab stays interactive instead of ending on the update screen. A fast crash-loop is guarded against (G65).

### 🐛 Fixes

- **Working-copy rows are clickable again.** The LFS banner and the commit box resize handle no longer overlap changed-file rows and steal their clicks; commit actions wrap instead of widening a narrow inspector, prefix pickers are no longer clipped by the changes scroller, and virtual diffs scroll to the first change once their rows paint (G80).
- **Windows discards and CLI shims behave.** `gitmoire.cmd` shims ship with CRLF line endings so `cmd.exe` can parse their labels, Unix shims always end with a newline, and discarding in a `core.autocrlf` repository (the Git for Windows default) no longer leaves cleanly merged or staged content looking dirty.
- **The Linux AppImage runs on older systems.** Release builds now run on `ubuntu-22.04`, so the AppImage's glibc floor drops instead of requiring a very recent distro.

### 🗑 Removed

- **Herdr layouts left Settings.** The Herdr layouts card is gone from Settings → AI Assistant, along with its commands. Layouts installed from the terminal are unaffected — manage them with `gitmoire add layout` and `gitmoire layout list|switch|update|remove`.
## [1.2.2] — 2026-12-22

### 🐛 Fixes

- **Linux releases build again, and the AppImage runs for every user.** The release workflow's AppImage permission check measured directories after extracting with the AppImage's own runtime, which masks them to `0700` no matter what modes are stored in the image — so healthy builds failed verification and no Linux release could ship. The check now reads the stored squashfs modes directly. The one real defect it was masking is fixed at the source: `AppRun.wrapped` was packed with mode `0770` (copied from the bundler's downloaded runtime), so unprivileged users got "Permission denied" launching the AppImage; the build now pre-seeds that runtime with world-executable permissions.
## [1.2.1] — 2026-12-21

### ✨ Improvements

- **Keyboard: `Ctrl+A` stages all, `Ctrl+P` pushes, `R › H/S/M` resets from a context menu.** Stage-all moved from plain `A` to `Ctrl+A` and push from plain `P` to `Ctrl+P` (`Shift+P` still force-pushes); both now override the terminal, like `Alt+A` already did. With a commit or branch context menu open, `R` then `H`/`S`/`M` hard/soft/mixed-resets to that commit or branch. The command palette keeps `Mod+P` and gains `Mod+K` on the repository screen, where `Ctrl+P` is the push shortcut.
- **Repo scripts in the right sidebar.** The inspector now has a collapsible Scripts section that detects runnable scripts in the open repository — `package.json` scripts (run through the detected package manager: pnpm, yarn, bun or npm), Composer scripts, Deno tasks, Make/Just/Rake targets, files in `scripts/`, `script/` and `bin/`, and root shell/Python/Ruby/Perl/PHP/PowerShell scripts. Clicking one opens a new terminal tab, focused, running it in the repo root, with a refresh button and filter for long lists.
- **Amending HEAD can take its tags with it.** If HEAD carries tags, amending it — from the commit box or the Edit commit message dialog — now asks whether to recreate them on the amended commit instead of silently leaving them on the old one. Annotated tags keep their message and tagger, lightweight tags move too, and cancelling the prompt backs out of the amend.
- **Force-push a tag from its menu.** The tag context menu gains a destructive "Force push to remote" item beside Push, behind a confirmation naming the tag and remote, for moving a tag that already exists upstream — for example after retagging on amend.
- **Ignored folders sit in the file tree.** With ignored files shown, folders such as `node_modules` now appear interleaved at their real depth among tracked files in the inspector's Files tree, dimmed and loaded on demand, instead of in a separate block below the tree.
- **More languages light up.** Syntax highlighting gains Lua, Dart, Scala, Elixir, Haskell, PowerShell, GraphQL, diffs and patches, R, Objective-C, Groovy, Protobuf, OCaml, F#, Erlang, Clojure, Julia, VB.NET, Handlebars, Nix, LaTeX, CoffeeScript and GLSL, plus extension and basename mappings for files such as `Gemfile`, `Jenkinsfile`, `.zshrc` and `*.jsonc`. Token scopes that previously rendered plain — class titles, selectors, sections, escapes, operators and diff additions and deletions — now take theme colours too.

### 🐛 Fixes

- **Linux release builds no longer fail on a missing launcher.** The packaging patch that makes the AppImage world-readable could exit 1 when `AppRun.wrapped` was absent, killing the build with "failed to run linuxdeploy"; it now always leaves a zero exit status.
## [1.2.0] — 2026-12-21

### ✨ Improvements

- **Vibe CLI support.** Mistral's `vibe` is detected as an installed agent and works for AI completions, orchestration roles, and model overrides.
- **Hide installed agents you don't use.** Individual detected CLIs can be hidden from the Agents sidebar, Add agent dialog, and command palette, with a menu to show them again.
- **Brand icons for built-in agents.** Claude Code, Codex, Gemini, OpenCode, Antigravity, Cursor, and Vibe now use their official Devicons marks by default; wizard and emoji overrides still work, and the style editor has a Brand option to restore them.
- **Reopen your last closed tab.** `Ctrl+Shift+T` now brings back the most recently closed tab for wherever you are — an editor file, a working-change diff, a terminal pane, an agent tab, or a whole repository tab — instead of opening the theme picker (still in the command palette).
- **Find in open files.** The in-app editor now supports the same find bar as diffs —
  match highlights, previous/next with wrap-around, and a `current / total` counter —
  via `Cmd/Ctrl+F` while you edit.
- **Find in diffs, tightened.** `Cmd/Ctrl+F` opens find from anywhere in a diff through
  the shared keymap, `Esc` closes the find bar before the diff view, and the match
  counter starts fresh when you switch files or commits.

### 🐛 Fixes

- **Linux AppImage launches for unprivileged users.** The AppDir is packed
  world-readable with executable launchers, so `AppRun.wrapped` no longer fails with
  "Permission denied" when the AppImage is run as a regular user; CI now verifies every
  build's permissions.
## [1.1.1] — 2026-12-16

### ✨ Improvements

- **Time Machine.** Scrub HEAD changes and local discard snapshots together, preview the historical graph and diffs, and recover commits or discarded work. Snapshot restores can be reversed from the timeline.
- **Copy diagnostics.** Get version information and redacted recent engine errors from Settings or the command palette. Logs stay on your device.
## [1.1.0] — 2026-12-16

### ✨ Improvements

- **Install Herdr gallery layouts from the terminal.** `gitmoire add layout <repo>`
  takes an owner/repo slug, a git URL, or a local path to a Herdr layout repository,
  clones it into gitmoire's `herdr-layouts` folder, registers it as a project, audits
  its mods, installs the layout and mods into the Herdr app home (renaming on clashes,
  never overwriting yours), merges its key bindings, applies its Claude Code
  statusline wrapper when one ships, then verifies with `herdr-app check` and switches
  to the layout. `--dry-run` prints the audit and plan without changing anything.
  A gallery page URL (`herdr.dev/layouts/<owner>/<name>`) works as the source too.
- **Gitmoire for Herdr: bundled layouts and mods in `herdr/`.** The `gitmoire`
  layout puts spaces/files/agents in a mono left sidebar and the commit graph in a
  right panel; `gitmoire-graph` makes the graph the main surface with Changes as a
  left sidebar beside it. Both run on the bundled `dark-magic` theme. The
  `gitmoire-graph` mod mirrors gitmoire's graph UI (Badge chips, corner rails,
  tail band, column headers, logo backdrop, drag-resizable columns, per-author
  identicon photos, repo logo + Open-in-gitmoire (`gitmo`) header button); the
  `gitmoire-spaces` mod (a clone of Herdr's shipped spaces mod) and
  `gitmoire-agents` mod restyle the sidebar in mono with gitmoire's repo logos
  matched from config and dark-magic wizard avatars — per-client seeded wizards
  for known agents, varied wizards otherwise — plus collapsible Previous
  (recent sessions on the current repo) and Installed (startable agents)
  sections. Repo logos are exported next to `projects.json` as a small index
  plus decoded files under the graph mod's `icons/repos/`, refreshed whenever
  the projects list loads.
- **Manage installed Herdr layouts.** `gitmoire layout list` shows installed layouts
  with their pinned commits (`--json` for scripts), `layout switch <name>` switches
  Herdr to one, `layout update [name]` fast-forwards the clone and reinstalls when
  upstream moved, and `layout remove <name>` uninstalls the layout and its mods —
  keeping files you edited since install (unless `--force`), mods shared with other
  layouts, your `keys.json` bindings, and the clone (unless `--purge-clone`).
- **Herdr layouts in Settings.** Settings → AI Assistant gains a Herdr layouts card:
  see installed layouts with their pinned commits, add one from a GitHub repo (review
  the audit and install plan before anything is installed), switch to it, update it
  in place, or remove it with a preview of exactly which files go.
- **Agents gets a right sidebar.** Enable it from the sidebar settings button, the panel rails, or Settings → Appearance. Drag a section by its grip — or right-click its header — to move it between the left and right sidebars, and choose each section's side in Settings too.
- **The Agents Git pane splits up.** Worktrees, History, and Working changes collapse individually and resize by dragging the dividers between them (double-click resets); sizes and collapsed state are remembered.
- **Sidebar sections reorder by dragging.** In both the Agents view and the graph view, drag a section by its grip to move it up or down (a line shows where it will land), right-click its header for Move up / Move down, and the order is remembered — in Agents, dropping on a section in the other sidebar also moves it across to that spot, while dropping on empty space appends it there.
## [1.0.4] — 2026-12-10

### ✨ Improvements

- **Graph terminals follow you into Agents.** Terminals opened in the graph view dock now appear as a collapsible "Terminals" group on the right of the Agents tab bar for the selected repository. Picking one shows that exact live terminal in Agents, and closing it there closes the dock pane too.
- **Global replay shows each repo, with real dates.** Global replay groups history per repository instead of one blended stream, and the range picker labels show the actual dates for the range you picked.
## [1.0.3] — 2026-12-10

### ✨ Improvements

- **The changelog is a hierarchy now.** What's new and the website's release log group versions by major, then minor, then patch, so each patch sits under the minor it belongs to. The newest patch carries a LATEST badge and is brought into view when the dialog opens.
- **Markdown renders in the changelog.** Bold, italics and links show as formatted text on the website instead of raw characters.

### 🐛 Fixes

- **Replay no longer breaks Stats on Linux.** Silent replay renders on canvas
  without creating an audio context, so a missing GStreamer audio sink cannot
  take down Replay or Wrapped; Wrapped card rendering remains canvas-based and
  works in Linux WebKitGTK.

## [1.0.2] — 2026-12-09

### ✨ Improvements

- **Wrapped and Replay per author.** In a single repository, pick one or more
  authors; stats, cards and records follow them, and Replay dims everyone
  else's commits on the graph.
- **Names and avatars.** Cards and Replay show who they are about, with a
  forge or Gravatar photo when one loads and a wizard avatar otherwise. A
  "Hide name & avatar" switch keeps a private Wrapped private.
- **Records during Replay.** Top maintainer, first commit, biggest release,
  biggest commit and more fade in while the graph grows, timed to the commit
  they belong to. Longer replays show more records.
- **New Wrapped cards.** A team card with top maintainers by commits and lines,
  bus factor and newcomers; biggest commits by lines and by files; net lines,
  median commit size, solo files, busiest month and weekend and night share.

### 🐛 Fixes

- **Worktrees no longer count twice.** Global Wrapped and Replay leave worktrees
  out of the repository list and count their main repository once.

## [1.0.1] — 2026-12-09

gitmoire is open source, and now points you to the repository.

### ✨ Improvements

- **Source and issues, one click away.** Settings → Updates gains a "Source and
  issues" card with buttons for the GitHub repository and its issues page.
- **README and website link the repository.** New GitHub and Issues badges and
  a "Source and issues" section in the README; the website gets a "Source on
  GitHub" button and GitHub and Issues links in its footer.
## [1.0.0] — 2026-12-09

1.0 opens the source under MIT and brings agent review into the app.

### 🚀 Major Features

- **The source is open.** gitmoire 1.0 goes public under MIT, with a rewritten
  README, contribution docs and a pull request template for people outside the
  project.
- **Agent review over any diff.** Review working changes, a branch range, or a
  pull request with an installed CLI agent (Claude Code, Codex, Gemini,
  OpenCode, Cursor, Antigravity). Findings arrive as inline draft comments with
  severity, editable bodies and optional suggestions; a side panel jumps between
  them and bulk-discards what you do not want. Built-in General, Security,
  Performance and No nitpicks presets ship with editable custom presets.
- **Post a review as one batch.** Drafts stay local until you press Post review.
  GitHub receives one review request, GitLab creates draft notes then publishes
  them in bulk, and Bitbucket receives comments one by one. Findings outside the
  diff fall back into the summary, and a moved head is flagged before posting.
  Reviews with no pull request stay local, and every run lands in the agent run
  log.
- **Repo Wrapped, Global Wrapped and replay in your own theme.** The share
  dialog and the replay both take a theme, so a card or a video keeps those
  colours instead of the app's, and a repository logo sits as a badge on the
  card or a watermark on the replay. A Year to date preset joins the ranges, and
  a This repo or Global switch chooses which repositories count, by group or by
  hand. A Global replay merges the selected repositories into one history and
  closes on the stats cards, and Global Wrapped gains a repositories card with a
  logo per repository.

### ✨ Enhancements

- **8-bit wizards for agent avatars.** The avatar builder gains a Vector or
  8-bit style switch, so the same palettes, hats and faces can be drawn as
  pixels.

### ⚡ Performance

- Opening a repository no longer runs the full refresh twice.
- Repository refreshes and file watcher updates share one working-copy status
  scan with Git LFS instead of rescanning LFS repositories.
- Indexing stats for a large repository no longer stops with a database lock.

### 🐛 Fixes

- **Replay holds up on awkward histories.** Reversed or unknown ranges are
  refused instead of drawn, a range whose start is not an ancestor of its end is
  rejected, HEAD, branches and tags resolve in demo mode, merges and side
  branches survive sampling, a GIF export keeps the duration that was picked,
  and Replay stays hidden when no repository is open.
- Dialogs and the command palette stay inside small windows, including when
  browser zoom and app zoom are combined; long contents scroll to their actions.
- Destructive confirmations initially focus Cancel, preventing an accidental
  Enter press from accepting the destructive action.
- Repository and custom summon shortcuts no longer trigger behind dialogs or
  menus, and composing text does not activate shortcuts. App zoom remains
  available inside dialogs.
- The repository picker announces its active result and keeps keyboard-selected
  rows visible, including after filtering or reaching an empty result list.
- Recent repositories, accounts and projects are saved atomically; an
  unreadable file is kept as a `.bak` copy instead of being silently reset.
- A poisoned internal lock or a missing tray icon no longer crashes the app.
- Terminal output keeps multibyte characters intact when they arrive split
  across reads.
- Failures to watch a repository, save an AI key to the system keychain, or
  start the agent message bus are reported instead of passing silently; the
  API key migration retries until it succeeds.
- A crash in the app's top-level providers now shows the error screen instead
  of a blank window.

## [0.17.1] — 2026-12-03

### ✨ Enhancements

- **Worktrees are renamed inline.** Hovering a linked worktree row reveals an
  edit button next to its name; renaming moves the folder on disk and updates
  agent recents so sessions keep pointing at the worktree in its new location.
  Worktrees that are open in a tab or running agent sessions must be closed
  first, and main, locked and missing worktrees stay read-only.
- **New tabs and recent agent launchers in the agents view.** Hovering a tab
  reveals a `+` that inserts a new tab page directly to its right on the same
  repository, and the sidebar footer lists the three agent types used most
  recently on the selected project, with a chevron for the rest.
- **Replay your repository's history.** Stats gains a Replay button (also
  “Replay history” in the command palette) that animates the commit graph
  from the first commit, or a chosen date or commit range, to HEAD:
  branches fork and merge across moiré rings, sigils and runes while tags
  and branch tips light up. Play, pause, scrub and change speed, then export
  a 10–60 s GIF or MP4 in 720p, 1080p, square or portrait. Long histories
  are sampled so merges, forks and tagged commits stay in the replay.

### 🐛 Fixes

- **Keyboard shortcuts reach gitmoire while a terminal has focus.** Agent tab
  switching (`Alt+1–9`, `Alt+←/→`, `Ctrl+Tab`), new agent and terminal tabs,
  pane split/close and the panel toggles are no longer swallowed by xterm.
  `Alt+←/→` still move by word in the repository shell, where no agent binding
  is live.
- **Checkout errors offer a way into the worktree holding the branch.** When a
  branch is already checked out in another worktree, the failure toast now
  carries an “Open worktree in gitmoire” action that opens that worktree in
  its own tab.
## [0.17.0] — 2026-11-21

### ✨ Enhancements

- **Agents view shortcuts and a new tab page.** `Ctrl+T` opens a browser-style
  new tab page with agent, terminal and orchestrator launch cards, `Ctrl+\``
  opens a terminal tab, and `Alt+T` / `Alt+O` open the add-agent dialog and
  orchestrator from the repo or agents view. Shortcut caps appear on hover in
  the sidebar footer, tab strip actions and command palette.
- **Sidebar and worktree management get multi-select.** Branch rows support
  hover checkboxes, `⌘/Ctrl`-click and `Shift` ranges with a bulk delete bar,
  branch folders offer select-in-folder and delete-folder actions, and worktrees
  can be multi-selected for bulk remove or forget in both the repo sidebar and
  the agents view.
- **The repo sidebar gets a right-edge inspector rail.** The graph view now
  mirrors the agents view with a slim collapse rail for the right sidebar, and
  its tooltip carries the `mod+shift+b` shortcut.
- **Destructive confirmations can be dismissed.** Branch delete, hard reset,
  force push, worktree removal, stash drop and discard-all-unstaged dialogs now
  offer “Do not show again”, with switches in Settings → Git → Warnings to
  re-enable them.
- **Repo Wrapped recap cards.** Stats gains a private Wrapped view with
  shareable recap cards covering commits, longest streak, busiest day and
  hour, top languages, most-touched files, biggest commit and agent runs.
  Privacy toggles hide repo names, file paths and emails, and filenames
  stay stable for sharing.
- **Continue a cherry-pick from the command palette.** When a cherry-pick
  pauses on conflicts, the palette now offers Continue alongside Abort, so
  a queued sequence can be resumed without hunting for the conflict view.

### 🐛 Fixes

- **Sidebar sections read the same across views.** Repo and agents sidebars now
  share section and empty-state components, with consistent header vocabulary,
  count chips and hover-revealed actions; repository row actions in the agents
  sidebar reveal both buttons on hover.
- **Pushes and post-checkout operations respect git hooks.** Pre-push hooks
  now run before a push and post-operation hooks run after fetch, pull,
  checkout and similar actions, with a failure dialog showing hook output
  instead of failing silently.
- **Queued cherry-picks survive conflict resolution.** Resolving conflicts
  resumes the rest of the queue instead of dropping it, resumed picks are
  recorded for undo, stale queues are cleared when a pick never starts,
  and sequences begun outside gitmoire explain how to finish. The same
  queued flow works from the Conflict Resolver via the shared sequencer.
- **Cherry-picks, reverts and rebases stay signed.** Rewritten commits now
  route through the signing path, so commit.gpgsign setups no longer lose
  signatures on those operations.
- **Rebases keep non-UTF-8 commit messages.** Messages that are not valid
  UTF-8 survive interactive rebase instead of being replaced or dropped.
- **Shared stats cards keep custom dates and stay readable.** Applied custom
  ranges survive navigation, square and portrait layouts use readable tile
  grids, and exported PNGs render the repo logo and gitmoire.dev branding
  clearly.
## [0.16.0] — 2026-11-19

### ✨ Enhancements

- **Git LFS files are staged and checked out correctly.** With git-lfs
  installed, staging an LFS-tracked file now stores a real LFS pointer and
  switching branches or pulling restores the actual content instead of pointer
  text. Without git-lfs, committing LFS-tracked files as raw blobs now needs
  explicit confirmation, and staging single hunks or lines of an LFS file is
  refused in favour of staging the whole file. Atomic commits follow the same
  rules, and a rejected plan leaves the staged state untouched. Discarding a
  modified LFS file or running a hard reset restores its real content.
- **The Omarchy wallpaper mirror now picks two theme wallpapers.** The dock
  terminal follows your live Omarchy desktop background and the agent terminal
  gets the next wallpaper from the same theme folder, so each surface gets its
  own art.
- **Home shows your repos at a glance.** The welcome screen gains a stats
  strip with your most opened repo, most terminal sessions, most commits and
  most recent activity, each linking straight into Stats. Open and terminal
  counts are tracked per repo and commit totals come from a cached command,
  so the strip loads fast.
- **Stats cards are ready to share.** Export any Stats view as a styled PNG
  in landscape, square or portrait, or as JSON and CSV, saved through the
  native file dialog with your repo logo ghosted behind the card. Long
  sections stay tidy behind collapsible cards and Show more toggles capped
  at ten rows.
- **Agent tabs follow you into the graph.** The toolbar shows up to two live
  agent tabs for the current repo with status badges and an overflow menu,
  so you can jump back without leaving the commit view. The Agents page also
  gains a slim toggle rail for its sidebar.
- **Repo tabs wear their logos.** Tabs show each repo logo before the label,
  and right-clicking a tab offers Set and Remove logo. Settings moved into
  the tab strip on the welcome screen to keep window controls in one place.

### 🐛 Fixes

- **App shortcuts work while a terminal is focused.** The terminal used to
  swallow every Alt+letter combination on the chance the app wanted it. It now
  hands up only the shortcuts that exist on the current view, so Ctrl+B
  toggles the sidebar and Ctrl+Shift+B toggles the inspector even while you
  type in the terminal.
- **The Omarchy wallpaper mirror works with real themes.** Theme wallpapers
  are multi-megabyte images that exceeded the old size limit, so ticking the
  mirror did nothing. The limit now accommodates them and both terminals
  follow your Omarchy theme within seconds of switching it.
- **Repositories no longer list twice under different path spellings.**
  Grouping now matches repos by normalized path, so trailing slashes or
  equivalent forms collapse to a single entry.
- **The What's new dialog stays quiet outside Tauri.** Demo and browser
  builds skip the version lookup that needs a backend, so no phantom
  update prompt appears.
## [0.15.3] — 2026-11-19

### 🐛 Fixes

- Linux build in CI
## [0.15.2] — 2026-11-18

### 🐛 Fixes

- **Alt+A opens the Agents view from inside a terminal.** The terminal was
  swallowing Alt+A and typing it into the shell, so the shortcut only worked
  outside the terminal. App shortcuts that use Alt are now handed up to the app
  first, including on keyboard layouts where Option produces a symbol.
  
## [0.15.1] — 2026-11-18

### ✨ Enhancements

- **Terminals can follow your Omarchy wallpaper.** With the Omarchy theme, the
  terminal and agent-terminal backgrounds can now mirror the wallpaper you have
  set in Omarchy, so the app stays in step with your desktop when you change it.
  The current wallpaper is also exposed to the app as a data URL.

### 🐛 Fixes

- **Mirrored wallpapers no longer bloat your saved settings.** When the Omarchy
  wallpaper mirror is on, the terminal wallpaper image is no longer written into
  the persisted settings, so it is not stored twice and does not go stale.
- **Linux AppImage launches on newer Ubuntu runners.** The bundled Wayland
  libraries are now removed wherever the build places them, not only in the
  paths it used to check. Before, a stray copy could make the WebView fail to
  create its EGL display and the app would open and do nothing.
## [0.15.0] — 2026-11-18

### 🚀 Major Features

- **A Stats page that reads your repository like a book.** A new Stats tab beside
  Home and Agents opens two views. Repo view starts with commit, contributor and
  line totals, then a year-long commit heatmap, busiest weekdays and hours, a
  contributor table with each author's added and removed lines and first-to-last
  dates, the hottest files by churn, a bus factor hint listing files only one
  person has touched, a codebase makeup panel (lines, files, size, branches,
  tags, languages) and a history timeline of the first commit, every
  100/1,000/10,000 commit mark, the biggest commit, the longest silence and your
  tags.

- **Global view counts you across every recent repository.** Commits and how many
  repositories they came from, longest and current streak, the shortest gap
  between two of your commits, top repositories and top languages by changed
  lines, plus the same heatmap and weekday/hour patterns. Your git email is
  always counted, and you can add up to twenty aliases so commits under an old
  address still count as you.

- **Agent usage, finally measured.** Every run the orchestrator starts is logged
  with its outcome and duration. The Global view totals runs, finished, failed
  and cancelled, draws runs per day and breaks the numbers down per agent, per
  repository and per run type, so you can see which CLI earns its keep.

### ✨ Enhancements

- **Export the numbers.** The Stats header exports the current view as a
  1200×630 PNG card painted in your active theme, as JSON or as CSV.

- **Count what matters, not what is vendored.** Churn and line counts honour
  `.mailmap` and linguist's vendored and generated markers, and skip lockfiles
  and binary assets, so a bundled dependency or a `pnpm-lock.yaml` never tops
  your hotspots.

- **Resize the branch/tag and author columns in the graph.** Drag either header
  edge to widen or narrow it, double-click the edge to reset, and both widths
  survive a restart.

### 🐛 Fixes

- **Double-click the top bar to maximize the window.** Double-click the empty
  space again to restore the previous window size.

- **Ctrl+Shift+V pastes once in the terminal.** The custom key handler let the
  native paste through as well, so the clipboard landed in the terminal twice.
  The shortcut now handles the paste on its own.

- **The Agents sidebar stops listing a repository twice.** Repositories open in a
  tab appeared under Open and again in the catalog, and ungrouped open repos wore
  an Other label. The catalog now lists only repositories you have not opened,
  and the Repositories count matches what is on screen.

### ⚡ Performance

- **Stats open instantly after the first pass.** Each repository gets its own
  SQLite index keyed on HEAD, built incrementally and resumable, and rebuilt only
  when the cached tip is no longer an ancestor of HEAD. A 4,400-commit clone
  indexes in about 70 seconds once; the next visit reopens in 18 ms and answers
  a query in 127 ms. Indexing shows its phase and progress, and can be cancelled.
## [0.14.2] — 2026-11-13

### ✨ Enhancements

- **Previous agent sessions link back to their CLI conversation.** gitmoire reads
  the Claude Code, OpenCode, Codex, Cursor and Antigravity session stores and
  matches each Previous entry by saved id, then by title and close time. A row
  with a match gets a Play button that reopens that exact conversation with the
  provider's own resume flags, so the sidebar history becomes a way back into
  the session instead of just a record of it.

- **A battleplan step picks its own agent and model.** Every step in the
  battleplan dialog now carries a provider and a model of its own, chosen from
  the models the CLI actually lists, so one plan can send refactors to a strong
  model and small fixes to a cheap one. A model that belongs to another vendor
  is dropped rather than passed to a CLI that would reject it.

- **The orchestrator and the fixer are roles you configure.** Two roles now sit
  beside the planner, worker and reviewer: the orchestrator runs the session and
  can hand the plan to a planner, and the fixer joins the worker's worktree to
  close the review loop. Leaving the orchestrator unset falls back to the
  planner's choice.

- **Send an issue straight to the orchestrator.** Pick a Linear or repository
  issue in the Orchestrator dialog and its text is delivered alongside your own
  instructions, with the branch suggestion following the issue and the brief
  telling the orchestrator not to fetch it again. Right-clicking an issue in the
  sidebar sends it to the dialog in one step.

- **Claude, Codex, Cursor and Antigravity say when they need you.** Each launch
  now carries a notification hook — `--settings` for Claude and Antigravity,
  `-c notify` for Codex, a merged stop hook for Cursor — so those sessions light
  up the same needs-you and finished badges as OpenCode. Cursor's hook stays
  quiet outside a gitmoire-launched session.

- **Settings splits into Global and Repository scopes.** The dialog is wider,
  with a scope switch and a repository picker, so Hooks and Issues sit next to
  the repository they affect while appearance, accounts and AI stay global.
  Search still crosses scopes: picking a hit switches scope for you.

- **The Agents sidebar hides and restores sections like the repository one.**
  The View menu toggles Repositories, Agents, Git and Previous, and Reset to
  defaults brings every section back. Hiding all of them shows an empty state
  with a Show all sections button instead of a blank panel.

- **What's New reads like the changelog.** Release notes render as markdown —
  headings, lists and links — and a link opens in your browser without
  navigating the app away from what you were doing.

- **Theme names get shorter.** Variant themes drop the Dark Magic prefix in
  Settings and the command palette, while stored theme ids stay exactly the
  same, so the theme you already picked does not move.

- **A new worktree tab sits with its repository.** Opening a worktree inserts
  its tab next to the main repository's tab and gives it the family's hue, so
  tabs for one project stay together — including after a restart.

- **Worktrees default to the folder you set.** New worktrees land in the
  worktrees folder from Settings when there is one and beside the repository
  otherwise, and the dialog says which applies before you hit create.

### 🐛 Fixes

- **OpenCode actually receives the orchestrator brief.** The TUI discarded the
  prompt pasted into the terminal right after launch, so an orchestrated
  OpenCode session started with no instructions. The brief is now passed with
  `--prompt`, and the session begins knowing what it was asked to do.
## [0.14.1] — 2026-11-13

### ✨ Enhancements

- **The Agents Git section is the home for your tree.** Working changes now live
  inside Git instead of a separate stack, worktree rows carry the repository logo
  and each worktree's own hue, and every open repository lists its worktrees
  beneath it. Click a worktree to open it as a tab so the next agent or terminal
  session starts there.

- **Open repositories follow your tab groups from Home.** Repositories you have
  open in the Agents sidebar are grouped and coloured the same way as on the
  welcome screen, with collapsible group headers, so a busy multi-repo setup
  stays scannable.

- **An agent tab pulls focus to its repository.** Switching to another session
  tab now selects that session's repository for working changes and launch
  context, so the sidebar always matches the agent you are talking to.
## [0.14.0] — 2026-11-12

### 🚀 Major Features

- **The Agents view can run the repository without leaving it.** Choose a
  repository or worktree in the sidebar and its working changes are right there,
  with staging, commit prefixes, discard, commit and AI atomic commits.
  Double-clicking a row opens its graph, Ctrl+Shift+Up/Down cycles repositories,
  and Ctrl+1-9 jumps to one. The Git section lists the selected repository's
  worktrees, and the Agents header in the repository sidebar now opens the full
  Agents view instead of only offering Add agent.

- **Agents report back when a turn ends.** An installed OpenCode TUI plugin
  feeds waiting, done and blocked states to the orchestra bus, and every agent
  session carries a run identity, so tabs and sidebar rows show a live badge —
  needs you, blocked, done, exited. Auto-close on completion stays scoped to
  orchestrated runs, so a session you started yourself is never taken away.

### ✨ Enhancements

- **A plain shell is one click away.** New terminal opens an ordinary shell tab
  from the Agents header, the + menu, the sidebar and the empty state, beside
  your agent sessions.

- **Write a reworded commit message with AI.** Edit commit message now has a
  sparkle button that drafts a message from the selected commit's own diff, not
  your working copy, using your commit style and prefix rules. Stop it any time
  and keep editing.

- **Extensionless scripts get syntax highlighting.** Files like `bin/deploy` or
  `run` now pick their language from the `#!` line (Python, bash/sh/zsh, Node,
  Bun, Deno, Ruby, Perl, PHP, `env`-wrapped or not) in the diff, blame and the
  editor.

- **Copy `path:line` from the diff.** The right-click menu in the diff and the
  file history now has Copy path:line, giving `src/app.ts:42` for the line under
  the cursor — the old line number for removed lines, the new one otherwise. A
  clipboard that refuses the write now says so instead of failing silently.

- **A calmer diff.** Added and removed lines use a softer background tint and
  word-level highlights are lighter, in every theme. The diff header also labels
  its Inline, Split, History and Blame buttons instead of leaving them as bare
  icons.

- **Secondary and faint text is readable in every theme.** Secondary text now
  clears 4.5:1 and faint text 3:1 against the app surfaces in all themes,
  including Nord, Tokyo Night, Midnight, Dracula and the light themes.

- **Graph lanes read as rails.** Branch and merge lines now turn with square
  corners instead of long curves, branch and remote chips take the colour of the
  lane they sit on, and lane spacing no longer squeezes together as history
  loads more branches.

- **Resize the graph column and pan wide graphs.** Drag the edge of the Graph
  header to set its width (double-click to go back to automatic), and Shift+wheel
  or a sideways trackpad swipe over the graph pans lanes that do not fit. Panning
  never repaints the rows, and each avatar stays pinned at the column edge while
  its lane is scrolled out of view. The width is remembered.

- **Compare two commits from the graph.** Select exactly two commits, right-click
  and choose Compare these 2 commits… to open the compare view between them —
  older as the base, newer as the head — with the files they differ in and a
  diff for each.

- **Show only commits that match your search.** The new filter button beside the
  graph search hides every commit that does not match the text or author you are
  looking for, instead of only highlighting matches; turn it off to get the full
  history back. Changing the search costs one history request, so filtering
  stays quick.

- **Pull warns before it hurts.** After fetching, Pull now dry-runs the merge or
  rebase it is about to do. If it would conflict, or your local edits are in the
  way, you get a prompt naming the files, with a choice to pull anyway, cancel,
  or stash just those files and pull. Nothing in your tree is touched by the
  preview, and one Pull click does a single fetch.

- **Submodules follow your checkout.** After a checkout, merge, rebase,
  cherry-pick, revert, hard reset or stash pop, initialized submodules move to the
  commit the parent now records, fetching it first when it is missing. A
  submodule with uncommitted changes, or one you moved yourself, is left alone.

### 🐛 Fixes

- **Agent terminals keep the first keys you type.** Characters typed while a
  session was still starting were dropped, so opening an agent and typing right
  away could lose them. Typed input is now held until the PTY is ready and
  replayed in order, and printable keys typed while focus has drifted to the
  sidebar go to the active session.

- **AI works on OpenAI's reasoning and newer models.** o-series and gpt-5 models
  reject `max_tokens` and `temperature`, so requests failed while Test
  connection looked fine. gitmoire now sends `max_completion_tokens`, leaves out
  `temperature`, and gives reasoning models extra room, retrying once if one
  runs out while thinking.

- **The file watcher no longer sticks to the wrong repository.** Switching tabs
  while a slow watcher was still starting could leave the old repository's
  watcher in charge, so the new tab stopped refreshing on file changes. A setup
  that finishes after its tab has gone is now discarded.

- **Switching themes repaints everything at once.** Inputs and checkboxes no
  longer fade from the old colours after the surfaces have already changed;
  transitions pause for the instant of the switch.

- **Continuing a rebase no longer drops the commit it stopped on.** A rebase
  paused on an `edit` or `break` stop (or where you amended or staged changes)
  now continues from that commit instead of failing or skipping it. Staged
  changes left at an edit stop are folded into the stopped commit.

- **Each session badge takes its repository's own colour.** The repository name
  beside a session in the Agents sidebar showed the global accent; it now uses
  that repository's extracted logo accent, hue-shifted for worktrees, so two
  repositories never read as the same place.

- **Orchestrated runs use the roles you picked.** Workers and role-based starts
  now follow the planner, developer and reviewer roles chosen in the
  Orchestrator dialog instead of falling back to battle-plan agent fields, and
  Cursor agents receive their brief as a positional argument, so the run starts
  with its prompt.
## [0.13.3] — 2026-11-12

### ✨ Enhancements

- **Agents start on the branch you pick.** Add agent now has a Branch menu, so a
  session can open on any local or remote branch instead of whatever the folder
  had checked out — the checkout is an undoable step like any other, and a dirty
  tree that refuses it cancels the launch. Turn on "Run in a new worktree" and
  the same dialog swaps to Start from, choosing the branch the generated agent
  branch begins from. Orchestrator gets the same Start from picker.

- **Working changes open an editor beside your agents.** Click a changed text
  file in the agents sidebar and it opens in a resizable pane next to the
  terminal, with syntax highlighting, the Markdown preview toggle, save, and a
  Show diff button. Binary and deleted files still open their diff instead.

- **The command palette works on the agents screen.** Cmd/Ctrl+P and Alt+P open
  the palette against the repository selected in the sidebar, so quick commits,
  branches, stashes and worktree commands apply to that repository instead of
  the last one opened. Anything that lives in the repository window — the file
  editor, blame and file history, reset, merge, patches, reflog, and the branch,
  worktree and checkout dialogs — takes you there and opens in place.

- **Every repository row has a graph button.** The graph action no longer waits
  for a hover: each repository and worktree in the agents sidebar keeps a
  visible glyph that opens its commit graph, while the terminal button still
  joins it on hover.

- **The repository sidebar lists only its own agents.** The Agents section on
  the graph screen showed every session in the app; it now keeps just the ones
  running in the current repository and its worktrees, titled by the session's
  own name, and worktree sessions show their worktree folder instead of the CLI
  program.

- **Alt+A toggles both ways.** The Agents shortcut used to be a one-way trip;
  press it again on the agents screen and gitmoire returns you to the repository
  graph.

### 🐛 Fixes

- **The agents graph keeps up with your commits.** The Graph section in the
  agents sidebar fetched once when the repository loaded, so a quick commit left
  it stale; it now refreshes along with repository status.
## [0.13.2] — 2026-11-11

### ✨ Enhancements

- **The agents sidebar is yours to arrange.** Repositories, Installed, Agents,
  Previous, Git and Working changes now stack in one column with draggable
  dividers between them: heights persist, a double-click resets them, and a
  visibility menu hides whatever you don't need. Graph is now Git, with compact
  ref chips in History and a Working changes row pinned on top.

- **Working changes without leaving the agents view.** A new section lists every
  changed file for the selected repository with its status letter, a staged dot
  and +/- counts, and shows `bin` for binaries. Click a row and gitmoire opens
  the repository if needed, then shows that file's diff.

- **Rows open a graph or a terminal.** Hover a repository, worktree or session
  row for graph and terminal buttons, or use the command palette's new Worktree
  actions group, which lists every live worktree by name.

- **Agents get their own worktree.** Add agent and Orchestrator carry a "Run in
  a new worktree" checkbox with a generated branch name — `agent/<name>-xxxx`
  or `orchestrator/<task>-xxxx` — validated as you type and remembered per
  dialog, so an agent can work without touching the branch you're on.

- **Orchestrator workers run side by side.** A run's workers open as split panes
  in a grid of up to four, each with its own status header and spawn spec.
  Workers that finish close themselves after about five seconds; ones that
  crash stay put and read `exited` instead of `done`.

### 🐛 Fixes

- **Cmd/Ctrl+B works in the agents view again.** The agents-scoped toggle shared
  a command id with the repository one, so the keymap listed two entries under a
  single name; it now has its own `agents.toggleSidebar` id.

- **Windows worktrees get sane names.** Agent worktree paths were named from the
  raw path string, so backslashes leaked into the branch name; paths are now
  split on the platform separator.

- **Orchestrator workers stay in their own worktree.** Worker environment and
  brief pointed at the repository rather than the worktree the worker was
  launched in; both now use the worker's own path.

- **Binary files stop reporting fake line counts.** Working stats generated a
  patch before checking the binary flag and reported nonsense additions and
  deletions; detection now runs after patch generation.

### ⚡ Performance

- **Working stats only poll what you can see.** Nothing is fetched until a row
  is on screen, cache entries are dropped once the last subscriber goes away,
  and regaining window focus triggers one refresh instead of waiting for the
  next tick.

### 🔧 Internal

- **`pnpm lint` runs Biome.** The hand-rolled lint script is replaced by a
  Biome configuration covering sources, tests and packages.
## [0.13.1] — 2026-11-10

### ✨ Enhancements

- **Paste images straight into a terminal.** Screenshot on the clipboard?
  Press paste in any repository or agent terminal and gitmoire saves the image
  to `.gitmoire/paste`, then types the path at the cursor. The folder is added
  to `.git/info/exclude`, so pasted images never show up as changes, and
  anything over 20 MB is refused.

- **Split agent terminals.** Ctrl+Shift+D (or the pane's right-click menu)
  splits the active agent tab into two panes with a fresh shell beside the
  agent; Ctrl+Shift+W closes the focused pane.

- **Rename and archive sessions.** Rename an agent from its tab, sidebar row or
  previous session, and the tab stops following the agent's own terminal title
  until you rename it again. Archive a session into the Previous section and
  unarchive it when it earns a comeback.

- **Previous sessions get their own section.** The agents sidebar now lists
  closed sessions with their repository badge, so a session from yesterday is
  one click from resuming, renaming or archiving.

- **Sessions follow the repository you pick.** The agents sidebar shows only
  sessions for the selected repository and its count follows. Start agent and
  Orchestrator now sit directly under the repositories list, and selecting an
  open repository activates its tab.

- **Agents wear their repository's colours.** Each agent tab and sidebar row
  shows the repository logo and an accent-coloured repository name, so a stack
  of terminals stays readable at a glance.

- **Changes at a glance in the sidebar.** A new Changes section lists every
  working-tree file; click one to open its diff without leaving the sidebar.

- **The add-agent dialog groups repositories.** Pick from Open repositories or
  anywhere else, instead of hunting through one flat list.

- **Terminal wallpapers show through.** With a wallpaper set, the terminal
  background turns translucent so the image reads behind your text instead of
  sitting behind an opaque panel.

### 🐛 Fixes

- **Terminal wallpaper no longer freezes the dock.** Object-returning store
  selectors built a fresh object on every render, so React re-rendered without
  end and the terminal never mounted; both selectors are now shallow-compared.
## [0.13.0] — 2026-11-07

### 🚀 Major Features

- **Agent orchestration.** New Orchestrator button on the Agents tab: describe
  a task (or a Linear issue), and an orchestrator agent questions you and
  draws a battleplan. Approve it in a dialog and gitmoire deploys one agent
  per task into its own worktree. Agents coordinate through
  `gitmoire agent start|notify|inbox|wait|plan|status`; `done`, `waiting` and
  `blocked` notifications show as tab badges and toasts. A bundled
  `gitmoire-orchestration` skill can be installed for Claude Code from the
  dialog. Configure the planner, feature developer and reviewer separately —
  provider and model in Settings → AI, or per run in the Orchestrator dialog —
  and the orchestrator starts a reviewer alongside the implementers. The model
  menu lists the real models each CLI reports (Codex, Cursor, OpenCode and
  Antigravity), and the model reaches the CLI as `--model`.

- **Agents live on their own tab.** Open Agents from Home with the same tab
  strip as repositories, or press Alt+A from anywhere. The sidebar lists
  project repositories, linked worktrees, installed agents and open tabs by
  group; sessions run in one pane with toasts when a tool rings the bell or
  exits. Home and Agents stay pinned in the tab strip; the Agents sidebar
  collapses with ⌘/Ctrl+B and shows running sessions plus a mini commit graph
  for the selected folder.

- **Compare any branch without checking it out.** Right-click a branch and
  choose Compare with current to see what it changed since it split, plus the
  commits ahead and behind, with a diff for each file. Read-only.

- **Copy commits as patches, apply patches with a preview.** Copy one or
  several commits as a patch from the commit menu. Apply patch… (and Apply
  patch from clipboard…) in the palette previews the files and applies the
  patch to the index with a three-way merge.

### ✨ Enhancements

- **Agents get wizard avatars.** New agents default to a seeded wizard avatar
  derived from their identity and color; picking an emoji opts out. Style,
  color, avatar and summon shortcut now live in one shared style card in
  Settings → AI and on the Agents tab.

- **Autosquash fixup! and squash! commits.** The rebase dialog and the graph
  now recognise fixup!/squash! subjects and fold them into the commit they
  target, so a clean history no longer means editing the plan by hand.

- **Connect Azure DevOps.** Settings → Authentication adds Azure DevOps next
  to GitHub, GitLab and Bitbucket. Paste a personal access token with the Code
  (Read & write) scope; gitmoire verifies it against your Azure profile and
  stores it like any other account.

- **Image conflicts resolve side by side.** Binary image conflicts now load
  the current and incoming versions from the index and show them in the
  conflict resolver; click the version to keep and mark it resolved, instead
  of hitting a UTF-8 read error.

- **Tune graph lane hues per worktree and in settings.** Appearance can rotate
  commit-graph lane colors by degrees; worktree tabs apply their lane hue
  automatically when a repository logo is not driving the palette.

- **Repository tabs work from Home and Agents.** Click an open repository in
  the strip or use Ctrl/Cmd+1…9 (and the prev/next shortcuts) while on Home
  or the Agents tab; gitmoire switches back to that repository view.

- **Agents sidebar folds and filters.** Collapse the Repositories, Agents, and
  Graph sections; fold worktrees under a repository or whole groups; hide a
  repository or worktree from Agents with a right-click and restore it from
  the eye control in the header.

- **Open the file behind a diff without leaving it.** The diff header now
  offers Open file in editor (or `E`), which loads the working-tree version
  of the file into the in-app editor so reviewed changes can be fixed in
  place.

- **Find anything in a diff or a conflict without leaving the pane.**
  `Cmd/Ctrl+F` opens a find bar in the diff view, file history and conflict
  resolver. It counts matches, toggles case matching, and steps through the
  results with Enter or Shift+Enter. In a conflict it searches current,
  incoming and result together, and labels which side the active match came
  from.

- **Commit menu: copy and open on the forge.** Right-click a commit to copy its
  hash, short hash or message, or open it on GitHub, GitLab, Bitbucket or
  Azure DevOps. Blame and file history can copy a permalink to a line (blame
  also to a whole hunk).

- **Add to .gitignore from the file menu.** Ignore a file, every file with its
  extension, or its folder. If git already tracks it, gitmoire offers to stop
  tracking it and keeps the file on disk.

- **Recall earlier commit messages.** Press ↑ in an empty summary to walk
  through the last 25 messages for the repository, or pick one from the new
  history button in the commit box.

- **Co-authors picker.** Choose co-authors from the people in the history (or
  type `Name <email>`) and gitmoire writes the `Co-authored-by` trailers into
  the description.

- **Hide branches from the graph.** Hide a branch, remote branch or tag from
  the ref menu, or show only one branch. A "hidden" pill in the graph header
  brings them back.

- **The working-copy row follows the head lane.** In the commit graph, the WIP
  row anchors to the lane of the checked-out commit instead of floating at the
  far left, so staged work visibly belongs to its branch.

- **Finished agent panes close themselves.** When an agent's process exits, its
  pane closes instead of leaving an idle terminal behind.

- **Ignored folders load on demand in the file explorer.** With ignored files
  shown, folders like `node_modules` appear collapsed and dimmed, and only
  read their contents when you expand them.

- **Worktree from a pull request.** Right-click a pull request and choose New
  worktree from this: gitmoire fetches the PR branch without touching your
  current checkout and opens the worktree dialog on it.

- **Rename repository groups, and a default group per project directory.**
  Double-click a group name to rename it. A project directory can now have a
  default group, which new repositories found in it join once.

### 🐛 Fixes

- **Home tab strip stays clear of the drag band.** The pinned Home and Agents
  chips sit above the frameless drag region; window controls line up with the
  tab bar and the redundant open-repository control is hidden on Welcome.

- **Home no longer shows two sets of window controls.** The draggable chrome
  on Welcome keeps a single close/minimize/maximize cluster.

- **Terminal tabs open in the repository you asked for.** Opening a terminal
  for another repository or worktree no longer creates the pane in the view
  you happen to be looking at.

- **Custom actions survive in linked worktrees.** Actions, their summon
  shortcuts and palette entries that are scoped to a repository now resolve by
  its main path, so they stay available inside every worktree.

## [0.12.3] — 2026-10-24

### ✨ Enhancements

- **Quick commits save the full prefixed message.** Saving a quick
  commit now stores the summary with the active commit prefixes
  applied, so reusing it restores exactly what would have been
  committed.

### 🐛 Fixes

- **Folder stage checkbox receives clicks after the hover reveal.**
  The decorative folder icon faded out on hover but kept swallowing
  pointer hits over the gutter checkbox, so staging an unchecked
  folder never fired once the fade settled. The icon is now
  non-interactive in both states.


## [0.12.2] — 2026-10-22

### 🚀 Major Features

- **The app tells you what just landed.** Every update opens a What's new
  dialog with the current version's release notes highlighted up top and
  earlier releases below, so the changelog comes to you. A Do not show
  again checkbox silences the auto-popup for good, and CHANGELOG buttons
  beside the version in the status bar and Settings → Updates reopen the
  notes any time.

- **Quick commits fill in the blanks.** Summaries and bodies accept
  `{{field}}` placeholders — applying one opens a fill-inputs dialog
  with live preview, `{{branch}}`, `{{author}}` and `{{date}}` prefilled,
  your last values remembered per field, and empty values dropping
  their bracket group.

- **Agents get wizard avatars.** Every agent can wear a hand-drawn SVG
  wizard — body, hat, eyes, mouth, staff and cape, each with six
  variants plus none — built in Settings → AI with live preview,
  keyboard pickers, swatches, randomize and reset, or an emoji
  fallback. Demo mode seeds Claude and Cursor with wizards.

### ✨ Enhancements

- **The home page keeps window controls in the corner.** Settings and the
  minimize/maximize/close buttons sit fixed in the top-right corner of the
  window (traffic lights stay top-left on macOS) above a full-width drag
  strip, so they no longer scroll away with the content.

- **Drag repositories straight into groups.** Project and recent rows are
  draggable, group cards highlight on hover, and dropping assigns the repo
  with a toast. Group entries drag between groups too.

- **Every repo row shares one full context menu.** Recents, projects, and
  group entries all get Open, Reveal, Copy path, Set/Change/Clear logo,
  group assignment, jump shortcut, and Remove from group/recents where
  applicable. Recent rows show logos, and group headers gain Open all,
  Group colour, and Remove.

- **Project logos go beyond image files.** The picker adds a Gitmoire icon
  tab and an icon-library tab, each with preset and custom colours saved
  as sharp SVG logos, alongside the existing From file and From
  repository options.

- **New worktrees copy ignored environment files.** The worktree dialog
  lists ignored `.env` files from the main folder with a Copy
  environment files checkbox, so secrets and local config carry over
  without ever being committed.

- **Closing a worktree tab offers cleanup.** Closing asks whether to
  also remove the worktree folder and, when safe, delete its branch,
  with explicit handling for dirty trees and missing folders.

- **Esc returns to the working copy.** Pressing Esc with a commit open
  clears the graph selection, closes the center diff, and focuses the
  inspector on the working copy.

- **The file explorer shows ignored files on demand.** A toggle next to
  Refresh reveals ignored files that are normally hidden, remembered
  across sessions.

### 🐛 Fixes

- **Shortcuts work on international layouts.** `Alt+letter` bindings
  now match the physical key, so macOS Option layouts that report a
  symbol (e.g. `π` for `Alt+P`) still trigger, and AltGr
  (`Ctrl+Alt`) counts as `Alt` instead of blocking the binding.

- **Folder stage checkboxes respond.** The folder row toggle is no
  longer a button swallowing the gutter checkbox, so clicking it
  stages or unstages the whole folder as intended.

- **Terminal stops swallowing app shortcuts.** `Ctrl+W`,
  `Ctrl+Shift+D`, pane navigation and tab-switch keys pressed inside
  the embedded terminal reach the app again, and closing the last
  pane collapses the panel instead of leaving it empty.
## [0.11.0] — 2026-10-19

### 🚀 Major Features

- **Quick commits turn repeat messages into one keystroke.** Save any
  summary plus description from the commit box as a reusable quick
  commit, then hit `Alt+P` to open a searchable palette that stages
  everything and commits immediately. Libraries can be global or
  per-repo, most-used entries float to the top, and every apply is
  undo-tracked with hook and merge/rebase guards.

### ✨ Enhancements

- **Commit message presets share one Settings home.** Prefix lists and
  message style move out of Git and AI into a new Incantations section
  alongside the quick-commits manager, and the old Incantations
  shortcut reference becomes Keyboard shortcuts.
## [0.10.1] — 2026-10-18

### 🚀 Major Features

- **Forge and Linear issues share one Settings home.** Settings renames Linear
  to Issues and puts forge issue visibility next to the Linear API key and
  project mapping. Assigned-to-you ordering uses assignees plus the viewer
  login, and forge issues get the same agent handoff as Linear — copy the
  agent prompt or spin up a worktree with an editable starting prompt.

### ✨ Enhancements

- **Reset mode picker answers to single keys.** With the reset dialog open,
  `H` picks hard, `M` picks mixed, `S` picks soft, and `Esc` closes it —
  `R` arms the reset from the graph as before.

- **Custom agents and custom commands split summon paths.** Custom agents open
  the agents pane on `Alt+Shift+1…9`; custom commands launch in a new
  terminal tab and stay in the palette. A menu beside Yolo offers quick
  launches for both.

- **Rebases and merges resume when conflicts are gone.** The conflict resolver
  continues an in-progress rebase or merge once the index is clean, using
  engine merge continuation and sequencer follow-through in the UI.

- **Stage whole folders from the working copy tree.** The folder row gains a
  hover gutter checkbox that stages or unstages every file under that folder
  instead of a trailing one-off control.
## [0.10.0] — 2026-10-15

### 🚀 Major Features

- **Linear issues live in the sidebar.** Connect a Linear workspace
  with an API key in Settings and the sidebar gains an Issues section
  listing your assigned issues with search. Each issue offers
  one-click worktree creation on its own branch with the agent prompt
  prefilled, so triage flows straight into code.

- **Repository groups tame the tab strip.** Repositories can be
  organized into named groups with per-group jump shortcuts managed
  from Settings, plus group menus on the tab strip and a groups panel
  for switching between whole sets of repos at once.

- **The diff viewer grows a viewport.** Diffs gain an ignore-whitespace
  (`-w`) toggle, dedicated change navigation with horizontal scroll
  handling, and text selection support — alongside a unified
  change-jump control that replaces the scattered nav buttons.

- **Markdown files preview in the editor.** Opening a Markdown file in
  a center tab gains an Eye/Code toggle that renders the formatted
  preview with links that open externally.

### ✨ Enhancements

- **Bisect and reflog move to the toolbar.** Starting a bisect from the
  toolbar uses the graph's selected commit as the known-good endpoint,
  and the reflog browser is one click away — no palette detour — while
  branch clean-up lists stale branches with better defaults.

- **Rewording a pushed commit asks before force-pushing.** The edit
  message dialog confirms the force push when the rewrite would move a
  commit already on the remote, and empty commits are refused with a
  plain explanation instead of failing silently.

- **Push failures name their refs.** Rejected refs arrive with per-ref
  reasons surfaced in the UI, so a refused push reads as a decision
  instead of a mystery.

- **Settings are searchable.** The Settings dialog gains a
  search-as-you-type filter that jumps to matching cards.

- **Syntax highlighting is embedded.** The highlighter ships its own
  language set instead of relying on the full bundle, and blame,
  minimap and file-history panes share the slimmer path.

- **Deleting files from the file explorer.** The explorer's
  right-click menu gains Delete with a destructive confirm and a Do
  not show again preference that the working-copy delete flow honors.

- **Faster history, refresh, graph and diff.** Commit history caches
  ordered ids per scope keyed by ref fingerprint with resumable file
  paging, the watcher drops ignored directories cheaply, the graph
  appends pages in place with stable row callbacks, and large text
  diffs cap at 20k lines behind a "show full diff" gate.

### 🐛 Fixes

- **The current branch keeps lane 0.** History lists the HEAD tip
  first so the checked-out branch never loses its lane to a tie.
- **Duplicate agent tabs from the Add dialog.** Adding the same agent
  twice opens two tabs again instead of focusing the existing one.
- **Linear assigned-issues query.** The client queries by viewer id
  variables so assigned issues resolve for the connected user.

### 🔧 Internal

- **AppImage bundling verifies its GTK patch.** The linuxdeploy GTK
  plugin patch is applied to a temp copy, syntax-checked and swapped
  atomically, failing loudly on unrecognized shapes instead of
  shipping unclosed blocks.
- **Cursor CLI detection follows upstream.** The `agent` binary joins
  `cursor-agent` as a known launcher with trust and output flags, plus
  Windows WinGet and install-dir lookup and node.exe relaunch.
## [0.9.2] — 2026-10-12

### 🚀 Major Features

- **Agents grow into a real workflow.** Cursor Agent joins the
  detected CLIs (`cursor-agent -p`) beside Claude Code, Codex,
  Gemini, OpenCode and Antigravity. Detection is now cached in one
  shared store, so the palette, the add dialog and Settings agree
  without re-scanning. Settings → AI gains a Built-in agents card
  to give each detected CLI its own color, icon and
  `Ctrl+Shift+1…9` summon shortcut with clash warnings, and the
  add dialog prints each shortcut next to its entry. Tabs that
  bell or exit while in the background wear a pulsing attention
  dot with a tinted label until you visit them. `Alt+A` toggles
  the agents pane per repository, `Ctrl+W` closes the active agent
  tab, and `Ctrl+Tab` / `Ctrl+Shift+Tab` switch agent tabs inside
  the pane and center tabs outside it. Closed tabs land in a
  per-repository recents list (kept at twelve, five shown) with
  one-click resume from the pane's empty state.

### ✨ Enhancements

- **Delete local, remote, or both copies of a branch — and sweep
  stale ones in bulk.** Right-clicking a branch now offers exactly
  what to remove, including the server-side copy via a push delete
  with its own confirmation, and remote branches in the sidebar can
  be deleted directly. The Branches and Remotes headers gain a
  clean-up action that lists stale branches oldest-first with merged
  status and age, pre-selects the merged ones, and deletes only what
  you tick. Protected branches stay out of reach.

- **Terminal splits are navigable and closable.** `Ctrl+[` and
  `Ctrl+]` cycle focus across terminal panes, each split gains its
  own close button, and the agent and terminal panes share one
  xterm mount path so renderers attach and resize identically.

### 🐛 Fixes

- **Shortcuts stop fighting over tabs.** `Ctrl+Shift+W` now closes
  the active terminal pane (previously `Ctrl+W`, which clashed
  with closing agent tabs), and the repo previous/next tab entries
  drop their `Ctrl+Tab` / `Ctrl+Shift+Tab` bindings so those keys
  can serve agent tabs and center tabs by focus.

### 🔧 Internal

- **Repository workflows removed.** `ci.yml` and `release.yml` are
  gone — builds, tests and releases run in gitmoire-releases.
  Build and publishing instructions move out of `AGENTS.md` into
  `RELEASING.md` and `docs/Distribution.md`.
## [0.9.1] — 2026-10-12

### 🐛 Fixes

- **The Linux AppImage no longer crashes on launch on Arch and other
  rolling distros.** The release build bundled Ubuntu's `libwayland-*`,
  which clashed with the host Mesa and made the WebKit process abort with
  `Could not create default EGL display: EGL_BAD_PARAMETER`, leaving a
  dead window. The AppImage now uses the system's libwayland, and the
  release workflow fails if a bundle ever ships it again.
## [0.9.0] — 2026-10-12

### 🚀 Major Features

- **Find the breaking commit with bisect on the graph.** Start bisect
  from a commit's right-click menu or the palette, then mark each
  checked-out commit Good, Bad or Skip from the sticky banner. Good,
  bad, current and skipped commits wear markers on the graph, the run
  survives tab switches and restarts, a dirty tree blocks the start,
  and the finish names the first bad commit with jump-to-commit and
  copy-hash actions plus Reset to restore the branch. No new
  single-key bindings — banner buttons, graph menu rows and palette
  entries only.

- **Recover anything lost with the reflog time-machine.** The palette's
  reflog browser lists HEAD and branch entries paged with an
  unreachable-only filter for commits no branch reaches. Each row
  restores as a `recovered/<short>` branch by default, offers detached
  checkout, or resets hard behind a confirm with a dirty-tree check
  and an undo entry. A banner notes entries expire when git
  garbage-collects them.

- **Let AI draft the conflict merge you still control.** The conflict
  resolver gains per-hunk Suggest next to Explain plus Suggest all
  with a progress count and Stop. Suggestions arrive as ghost previews
  with Accept, Edit and Discard through the existing pick path, never
  auto-accept and never auto-stage. Marker leaks, code fences, empty
  output and binary or lockfile hunks are rejected, and the first
  suggestion per session discloses the lines sent with the provider
  choice respected.

- **The app updates itself.** gitmoire checks the signed updater feed
  from the public releases repo on startup and on a schedule, and
  offers a Software update section in Settings with Check now, an
  automatic-check toggle, interval choices, and a skipped-version
  reset. When a newer version lands, a dialog shows the release notes
  with Update, Skip version and Later; downloading verifies the
  signature then restarts into the new version. Silent checks respect
  a skipped version instead of nagging.

### ✨ Enhancements

- **Six new Dark Magic themes.** Grimoire and Moonmilk for light
  surfaces, Kraken, Phosphor, Magenta and Synthwave for dark ones —
  each with tuned lane palettes, all previewed beside the UI swatches
  and selectable in Settings → Appearance.

- **Choose what the sidebar shows.** Settings → Appearance lists every
  sidebar section — branches, agents, worktrees, pull requests,
  issues, remotes, tags, stashes and submodules — with toggles to
  hide what you never use and a reset back to defaults. Hidden
  sections stay out of the way without losing their data.

- **Clone from your own GitHub list.** The clone dialog gains a panel
  that lists your repositories from the connected GitHub account with
  search-as-you-type filtering and one-click URL select. No account
  yet shows an inline token connect instead of sending you to
  Settings first.

### 🐛 Fixes

- **Staging hundreds of files no longer freezes the app.** The file
  explorer used to re-walk the whole working tree after every stage
  and discard; it now refreshes only when files actually appear or
  disappear, so staging large selections stays responsive. One
  unreadable path also no longer fails the entire batch — the rest
  still stages, and the files that were skipped are named.

- **Bulk stage and discard finish the batch.** A single bad path used
  to abort the whole stage before the index was written and folder
  paths were rejected outright. Bulk calls now stage what they can,
  expand folders, and report the rest, while discarding a selection
  runs in one backend pass with leftover reporting instead of one
  IPC round-trip per file.
## [0.8.0] — 2026-10-06

The release that leaves the window. `gitmo` becomes a terminal-first command
line that commits, amends, discards and cleans up branches without ever opening
a window, pull requests grow a read-only detail view with two new forge
adapters behind it, worktrees learn to prune themselves, and the whole app
starts talking like Dark Magic Studios.

### 🚀 Major Features

- **The command line gets the full ritual.** `gitmo` is no longer just a
  launcher — it runs four headless wizards that never boot a window, so they
  work over SSH and on a machine with no display.
  - `gitmo commit` lists the changed files and takes `1,2`, `a` (all) or `e`
    (amend) exactly like the working copy, offers the same configured prefix
    lists (gitmoji by default), holds the 50/72 message line, and prints the
    new and pre-commit oids so `git reset --soft` is always your undo.
  - `gitmo yolo` amends HEAD keeping its message with hooks skipped, and
    refuses when the branch is ahead of its upstream — rewriting published
    commits wants a `--force` and a confirm.
  - `gitmo discard` shows what it will destroy, makes you confirm (default No),
    and re-reports any leftovers. `--staged-only`, `--unstaged-only` and
    `--dry-run` are there, and `--force` still confirms — nothing is ever
    discarded silently.
  - `gitmo cleanup` fetches and prunes first, then shows local and remote
    branches in a picker with merged branches pre-checked and your current,
    default and worktree-held branches excluded. Unmerged and remote deletes
    confirm per branch, and `--dry-run` is pipe-safe.

  Every wizard routes through the same engine as the GUI, so signing, discard
  verification and worktree guards stay identical in both worlds.

- **Pull requests open in place.** Clicking a pull request now opens a
  read-only detail dialog — title, author, branches, state and draft flag,
  description, the commits on the branch, the check/CI rollup and a
  best-effort review state — with Open in browser as the only route to
  anything interactive. It stays read-only by design: no comment box, no merge
  button. Two adapters join GitHub, GitLab and Bitbucket Cloud to power it —
  **Bitbucket Server** (self-hosted `/rest/api/1.0`, Bearer PAT) and **Azure
  DevOps** (`dev.azure.com` and legacy `visualstudio.com`, Basic `:PAT`) — both
  authenticated through connected accounts like everything else. Checks that
  cannot be resolved render "unavailable" instead of hiding the PR.

- **A read-only issue browser.** GitHub, GitLab and Bitbucket Cloud repos get an
  **Issues** section in the sidebar (collapsed by default, filtered by the same
  search box) with a detail dialog for the description, labels and comment
  count. Like pull requests it is display-only — Open in browser handles
  everything else — and a repo with its tracker disabled just shows "Issues
  unavailable" without touching the pull request list.

### ✨ Enhancements

- **Stashes and the WIP row are first-class on the graph.** The working-copy
  row now splits staged, modified and untracked counts, stashes everything in
  one click, opens the staging view, focuses the commit box on `Enter`, and
  previews the changed files on hover. Right-clicking a stash offers Create
  branch from stash and Rename stash, stashing can keep the index, and the
  inspector marks files that came from the untracked tree.

- **Git hooks are visible, and committing can run them.** Settings gains a
  Hooks section that lists the repository's hooks (honouring `core.hooksPath`),
  toggles them without deleting anything, and shows their contents. An opt-in
  per-repository switch runs `pre-commit` and `commit-msg` on commit; when a
  hook fails the commit stops and a dialog shows its output with Retry and
  "Skip hooks and retry".

- **Bring your own commands to the palette.** Register named commands globally
  or per repository and run them in a terminal tab or in the background with
  captured output, optionally behind a confirmation. Arguments expand `{repo}`,
  `{branch}`, `{sha}` and `{file}` as separate values — never through a shell —
  and an action can be summoned with `Ctrl+Shift+1…9`.

- **The commit prefix picker searches as you type.** Focusing a prefix in the
  commit box now opens a searchable list — type to filter its values, type one
  that does not exist yet to add it to the list, and press `Esc` to skip to the
  next prefix (or straight to the summary when it is the last one). Arrow keys
  walk the list and keep the highlighted value in view.

- **Every menu shows its keys.** Context menus across the app now underline
  the quick-select letter for each action and print the keyboard shortcut
  beside it wherever one exists, so it is obvious that `M` merges or `R`
  resets. Right-clicking a local branch pill on the commit graph also offers
  Rename, opening the same dialog the sidebar uses.

- **Split the terminal.** The embedded terminal now holds side-by-side panes
  per repository: `Ctrl+Shift+D` splits, `Ctrl+Shift+W` closes the active
  pane, and the active pane wears a primary-colored edge so you always know
  where you are typing.

- **Agents get names, colors, and keys.** Saved agent commands can carry a
  color, an icon, and a `Ctrl+Shift+1…9` summon shortcut, while detected CLIs
  show their own house colors. The command palette gains an Agents section
  that launches them without opening duplicates, and agent tabs switch with
  `Alt+←/→`, `Ctrl+PageUp/PageDown`, or `Alt+1…9`.

- **Push before you open the pull request.** The Create dialog now offers a
  Push branch button when the current branch is unpushed or ahead of its
  upstream — it pushes with tracking and reloads the pull request list, so you
  can create without leaving the dialog.

- **Worktrees that tidy up after themselves.** Launch the AI CLI you already
  have directly inside a linked worktree's folder, and give each repository its
  own setup script (Settings → Worktrees) so a fresh checkout runs the right
  install instead of the global default. A worktree whose branch has landed in
  the default branch now wears a Merged badge, and one click removes both the
  folder and its branch — refusing a dirty worktree unless you force it.

- **A title bar that belongs on your OS.** macOS gets round traffic lights in
  the top-left corner, Windows keeps its minimize, maximize and
  minimize-to-tray buttons, and Linux draws no window controls at all.

- **The app speaks Dark Magic.** The tagline, the splash motto ("Summoning your
  repositories…"), the empty, busy and done messages, and the failure toast
  ("the spell fizzled") all move into one voice file; the settings tabs are
  renamed Glamour, Wards and Incantations, and the accent presets become Hex,
  Absinthe, Moonstone, Nightshade and Bloodmoon. Git terms and every shortcut
  stay literal. Two easter eggs ride along: a thirteenth commit and the
  witching hour.

### 🐛 Fixes

- **Staging a folder just works.** Checking the box on a folder stages
  everything inside in one go instead of failing with an index-locked
  error, and a stale lock now tells you to remove `.git/index.lock`.

- **Switching repositories no longer collapses the next repo's tree.** The
  working copy's folder tree now resets its fold state on a repo switch, so a
  folder you collapsed in one repository no longer arrives collapsed in another
  that happens to share its name.

- **Stash details stop showing extra parents.** Opening a stash commit now
  shows a single parent instead of leaking the internal index and untracked
  parents, so the inspector stays readable.

- **Dropping a stash asks first.** The sidebar Delete action now confirms
  and names the stashed changes before deleting, so a stray click no
  longer destroys work you cannot recover.

- **Pure black stays pure black.** The OLED theme pulls raised surfaces and
  overlays closer to true black, so dialogs and menus stop glowing grey
  against the background.
## [0.7.0] — 2026-10-02

### ✨ Enhancements

- **Agents run beside your commits.** The sidebar gains an Agents section: add one
  and it opens an interactive terminal split next to the commit graph (graph 30,
  agent 70), pre-filled with the AI CLIs found on your machine — Claude Code,
  Codex, Gemini, OpenCode, Antigravity. Run several at once as closable tabs, or
  save your own commands in Settings → AI.

- **→ walks the changes.** With a diff open, `→` jumps to the next change, the
  same jump as `N`, including from the file list. File history gets `N` / `P`
  and the change arrows too.
- **Step through repositories.** `mod+Shift+[` and `mod+Shift+]` move to the
  previous and next open repository, next to `mod+1…9`.

### 🐛 Fixes

- **Force push asks first.** The Push menu and `Shift+P` now confirm and name
  the remote branch that will be replaced before pushing.
- **Alt+Arrow reaches the shell.** The embedded terminal sends the Alt arrow
  sequence itself, so coding agents' "Alt+Up to answer" shortcuts work.
## [0.6.0] — 2026-09-27

The worktrees-get-serious release. Worktrees now have a manager of their own, a
setup script so a fresh checkout is never a half-installed one, and a hue of
their own so you can tell six of them apart at a glance. Plus the graph wears
whatever colors you point it at, and amend hands you the message you already
wrote.

### ✨ Enhancements

- **A manager for your worktrees.** `mod+Shift+W` (or the palette's "Manage
  worktrees…", or the new button in the sidebar's worktrees header) opens a
  keyboard-driven list of every linked worktree: ↑ ↓ to move, ⏎ to switch,
  ⌫ to remove, and `⇧`+`⌫` to remove the folder *and* its branch in one go.
  Missing folders can be forgotten instead of deleted, removing the worktree
  you are standing in bounces you back to the main checkout first and kills its
  terminal session, and a branch can be deleted on its own without ever
  touching the folder.

- **New worktrees install themselves.** Settings gains a Worktrees section with
  an install script that runs in every new worktree the moment it is created —
  `pnpm install`, a `.env` copy, a toolchain fetch, whatever your project
  needs — with `GITMOIRE_WORKTREE` pointing at the folder. Output is surfaced
  in the toast, a failure keeps the worktree and shows the log so you can rerun
  it, and "Test on current repo" runs the script where you are before you trust
  it with every future checkout.

- **Worktree settings finally have a home.** The default worktrees location
  moves out of the sidebar of your mind and into Settings → Worktrees, with a
  browse button, a reset to "beside the repository", a live list of the linked
  worktrees with their branch and path, and per-row remove / delete-branch
  actions.

- **Every worktree gets its own color.** A worktree tab and its sidebar row now
  wear the main repo's logo hue-rotated by a stable hash of its path, so eight
  checkouts of the same project read as eight distinct things at a glance —
  and the app accent follows the same shift, per repo, so the worktree you are
  in is the color you are working in.

- **Git graph colors are yours to pick.** Appearance gains six lane palettes —
  Gitmoire, Dark Magic, Neon, Pastel, Mono and Project — each tuned separately
  for dark and light themes, previewed next to the UI swatches so you can see
  the lanes still read against your buttons, status and diff colors. Project
  extracts a six-color palette from the open repo's logo, re-extracted on repo
  and theme switches and never bleeding between repos.

- **The rune loader is now the app's only busy state.** Toolbar fetches, AI
  commit messages, AI review, AI conflict resolution, PR descriptions and
  "Stop explaining" all cycle the same rune strip instead of a generic spinner
  or a re-animating logo, and the glyph count is now a prop so a button can
  show one rune where a panel shows three.

### 🐛 Bug Fixes

- **Amend starts from the message you already wrote.** Flipping the Amend
  checkbox — or hitting "Amend last commit…" or the keyboard shortcut — now
  loads HEAD's summary and body into the commit box, and the toggle no longer
  yanks focus out from under you.

- **`pnpm tauri:build` works on Windows.** The build wrapper was a bash script,
  which `cmd` refused to run — every release build on Windows died with
  "'scripts' is not recognized as an internal or external command". The wrapper
  is now a Node script (like the other release tooling), so signing-key
  loading, the Linux `NO_STRIP` + linuxdeploy patch, and the updater-signing
  exit-1 tolerance all behave identically on every platform.
## [0.5.3] — 2026-09-25

### ✨ Enhancements

- **Stage or discard a whole folder from the working copy.** Folder rows in
  the staged and unstaged trees now expose a checkbox to stage or unstage
  every file underneath plus a discard button, reusing the existing bulk
  paths — so folder-wide operations no longer require selecting files one
  by one.

### 🐛 Bug Fixes

- **Dialog scrim now follows the theme.** The modal overlay moves from a
  hardcoded black fill to a theme-driven `--overlay` token registered in
  the design system, so light and custom themes dim correctly instead of
  dropping a dark scrim over a light UI.

## [0.5.2] — 2026-09-25

### 🐛 Bug Fixes

- **Push now names the refs the remote rejected.** When a push fails, the
  dialog lists every ref the server refused with its reason instead of toasting
  success and silently dropping the rejected refs. The fix also reads the
  non-fast-forward case in plain language and offers either Pull with rebase or
  Force push from the toolbar, with a line on when each is the right move —
  so a rejected push becomes a visible decision instead of a mystery.

- **Side-by-side selections no longer snap across blank lines.** Dragging a
  selection across the empty side of a split diff pair stayed anchored to the
  top of the gap instead of following the cursor; the empty half now holds an
  invisible anchor so the selection tracks the drag end to end.

- **The terminal now picks up your login environment.** The embedded shell
  probes the login shell once for its environment on start, so Homebrew tools,
  fnm/nvm/volta shims and CJK input resolve the same way they do in a normal
  terminal — and a UTF-8 locale is kept so echoed text is not mangled.
## [0.5.1] — 2026-09-25

The let-the-machine-book-it release. AI now reads your working copy and
books every change into its own commit, the Git verbs you reach for a
hundred times a day finally have keys, and the AppImage stops leaking its
own launch environment into everything it spawns.

### 🚀 Major Features
- **Shipped AI atomic commits.** One button — or `mod+Shift+A` — hands your
  uncommitted changes to the AI, which splits them into logical commits: each
  hunk and whole file becomes a selectable unit, the plan arrives as an
  editable list of conventional messages with their units underneath, and
  approving books them in order through the native batch engine. Unassigned
  units are surfaced before you approve, messages can be re-rolled with a
  free-form note, and a conflict or a paused merge/rebase blocks the flow
  before it starts rather than failing halfway.
- **Bound the rest of the Git verbs to keys.** Force push (`Shift+P`) and
  push-with-tags (`Shift+T` / `Ctrl+T`) join fetch, pull and push in the
  registry, and `Ctrl+C` now aborts an in-progress merge, rebase or amend —
  carefully refusing to fire over the terminal, an open menu or a live
  selection, so copy still works.

### ✨ Enhancements
- **Tuned the AI style for atomic commits.** The atomic planner ships a
  default instruction set (one logical change per commit, conventional
  format, tests kept with the change they cover) and accepts a custom
  override in Settings, matching the commit and review style controls.

### 🐛 Bug Fixes
- **Sanitized the AppImage environment for every child process.** linuxdeploy's
  launch hooks exported `PYTHONHOME`, `GTK_THEME`, `GDK_BACKEND`, the launcher
  vars and the mount's own `PATH`/`LD_LIBRARY_PATH`/`XDG_DATA_DIRS` entries,
  and children inherited the lot — `PYTHONHOME` alone made every Python script
  in the terminal fatal (zsh plugins like alias-tips spewed on each command),
  and the mount's `usr/bin` shadowed the system `xdg-open`. The new
  `appimage_env_overrides` pass removes the launcher vars and filters mount
  entries out of *any* variable pointing into `APPDIR`, applied by `proc::hidden`,
  the terminal PTY shell and `search_path`, so mise, git, ssh, editors and AI
  CLIs behave exactly as they do outside the AppImage.
- **Handed prefix-picker focus back to the summary.** Radix returned focus to
  the chip trigger on menu close, yanking it off the message right after the
  last pick; focus now lands on the summary explicitly once the menu unmounts,
  and Escape on a chip jumps there too.
- **Stopped long repository names from breaking the toolbar.** The switcher is
  now `min-w-0` with truncating name and branch lines, so a deep path or a
  worktree suffix no longer pushes the controls out of the bar.
- **Fixed the quit button border.** It renders as a ghost button with the
  danger tint instead of a mismatched outline.

### 🎨 Design
- **Matched the commit prefix picker to the TTY direction.** Square mono chips
  with a primary/15 selection fill and an accent hover edge replace the rounded
  pill that floated out of the commit box it lives in.

### 🔧 Internal
- **Documented the release runbook.** New `RELEASING.md` walks the changelog →
  `release-it` → CI draft → publish path, and `.env.example` records the
  updater signing variables.
- **Fortified the suite.** Engine tests for the atomic batch planner, demo-mode
  coverage for the prefix picker, file-filter and atomic dialog, and e2e cases
  for force push, push-with-tags and amend abort.
## [0.5.0] — 2026-09-24

The keyboard-first release. Commit prefixes turn conventions into
keyboard dropdowns, every binding lives in one registry with an on-screen
reference, and repo-hopping is all shortcuts — while the glass menus that
ate every click finally let go.

### 🚀 Major Features
- **Launched keyboard-selectable commit prefix lists.** Define up to three
  global prefix lists and pick from them with keyboard dropdowns in the
  commit box — focusing the box opens the first list, choosing a value
  advances to the next and finally to the summary. Ships with a curated
  gitmoji catalog, one-click "Add gitmoji list" and "Insert gitmoji",
  per-repository persisted selections, and 50/72 + AI generation that
  account for the active prefix.
- **Shaped prefix lists with templates.** Each list can carry a template
  like `<type>(<scope>):`, `[<scope>]<type>:` or `<type>-` instead of the
  default space-and-colon join — tokens are the list names, empty groups
  drop when a list is not picked, and the prefix glues to the summary when
  the template ends with `-`, `/`, `_` or a dot. Live preview in Settings,
  blank keeps the old behaviour.
- **Built the central keymap registry with on-screen reference.** Every
  binding is declared once in `shared/keymap.ts` and bound by id, so a key
  cannot exist without showing up in Settings > Shortcuts and the `?`
  overlay. Symbol keys like `?` match without phantom Shift.
- **Turned repo-hopping into shortcuts.** Ctrl+W closes the active repo,
  Ctrl+O opens a searchable recent/discovered dialog with browse and clone
  actions, H goes home with Esc reopening the last repo, Ctrl+1–9 jumps to
  a tab position, and Home moved out of the toolbar into the tab strip with
  slot chips while mod is held plus a palette entry.
- **Remapped the palette to mod+P.** Ctrl+K is now the full shortcuts
  reference; the palette lives on Ctrl+P across registry, hints and docs.
- **Quit gitmoire from anywhere.** Quit button plus palette entry and the
  app.quit binding, all routed through the quitApp transport with the
  shortcut shown on every surface.
- **Colored the repo logo by sync status.** The switcher logo now reads
  yellow for uncommitted changes, red for an in-progress rebase or merge,
  blue for a diverged branch, purple when clean and pushed — precedence
  busy > diverged > dirty > synced.

### ✨ Enhancements
- **Added the Mono interface font preset.** The bundled JetBrains Mono
  stack is a one-click interface option for the TTY direction; custom
  family input still allows any override.
- **Drove `--font-mono` from the terminal font setting.** Diffs, hashes,
  paths and the editor follow the terminal choice, VirtualDiff drops its
  canvas measure cache on change, and third-party toasters inherit
  `--font-sans`.
- **Refreshed the Night theme from dark-magic-night.** Surfaces, muted
  foreground and swatch dots now track the VS Code theme, and the syntax
  variable goes mint (`#66eeaa`) instead of gray.
- **Moved commit prefixes next to the editor card.** The prefix settings
  live with the other commit settings, and the font section names what
  each setting drives.
- **Added terminal clipboard shortcuts and copy on select.**
  Ctrl+Shift+C copies the terminal selection and Ctrl+Shift+V pastes the
  clipboard into the terminal — both are intercepted before the shell so
  they never leak keystrokes, while plain Ctrl+C still interrupts. A new
  "Copy on select" toggle in Settings → Appearance → Terminal clipboard
  copies terminal text to the clipboard as soon as it is selected. The
  right-click Copy/Paste menu shares the same path, and both shortcuts are
  listed in Settings → Shortcuts.

### 🐛 Bug Fixes
- **Stopped glass surfaces from hijacking fixed-position menus.**
  `backdrop-filter` made each glass panel the containing block for its
  fixed descendants, so context menus opened at the panel origin plus the
  pointer offset and could not be clicked at all. Background and blur now
  live on a `::before` overlay, keeping the glass look with a filter-free
  surface — repairing sidebar, inspector, working copy, file history,
  terminal and diff menus at once.
- **Kept graph arrow keys out of open menus and the commit box.** Radix
  moves focus into a dropdown on open, so the window-level graph handler
  walked commit selection instead of menu options. Guards on open menus
  and commit-box focus stop the steal, including the prefix dropdowns.
- **Kept the sidebar section action visible for keyboard users.** Tabbing
  into the header action no longer drops it when hover is gone.

### 🔧 Internal
- **Declared the TTY terminal direction.** New retro/terminal
  keyboard-first spec in `packages/design-system/SPEC.md` wins over older
  design rules for new work; backlog and audit in
  `docs/audit/2026-09-24-tty-audit.md`.
- **Covered the new ground with unit tests.** Keymap registry, repo-sync
  tone resolution and commit-prefix parsing all ship with tests.
## [0.4.0] — 2026-09-23

The glass-and-shortcuts release. gitmoire now wears your repo's logo as a
cinematic backdrop behind the graph, every surface went translucent glass,
files open straight from the command palette with real icons, and the
keyboard-first flow picked up four new single-key superpowers.

### 🚀 Major Features
- **Shipped the logo backdrop + glassy surfaces.** Your repo's logo now looms
  behind the commit graph with a radial fade for readability, while the
  toolbar, tabs, sidebar, inspector, status bar and diff surfaces all went
  translucent backdrop-blur glass. The app finally feels like it looks.
- **Unleashed file icons + open-from-palette.** Every file row now wears its
  own explorer icon, and ⌘K → Open file… jumps you to any file with
  Ctrl + ⇧ + P. No more hunting through trees.
- **Launched project logo controls in Settings.** Set, change or remove the
  active repo's logo without leaving Settings — with a live preview of the
  current logo per repository.

### ✨ Enhancements
- **Supercharged the keyboard flow.** Four new single-key shortcuts: toggle
  amend (E), create branch (B), new worktree (W), create tag (T) — all
  wired into the palette with visible key hints, plus a proper chord display
  for Ctrl + ⇧ + P.
- **Dramatically hardened logo matching on Windows.** Logo lookup now
  normalizes UNC prefixes, slashes, trailing separators and case, so a logo
  set from one path spelling survives every other spelling Windows throws
  at it.

### 🐛 Bug Fixes
- **Obliterated the Windows Reveal-in-Explorer dead end.** Forward slashes
  are converted before hitting Explorer's `/select`, so Reveal now lands on
  your file instead of silently opening Explorer's default folder.
- **Eliminated the Windows terminal MODULE_NOT_FOUND trap.** The embedded
  terminal now prefers pwsh, falls back to powershell, and passes
  `-ExecutionPolicy Bypass -NoLogo` so your profile loads and fnm/nvm/volta
  shims activate — `pnpm run <script>` just works.
- **Squashed a Settings crash.** Wrapped the Settings dialog return in a
  fragment to fix broken JSX.

### 🔧 Internal
- **Documented the Linux mise shim trap.** Running the AppImage as a bare
  filename hands it to mise's command-not-found handler on zsh machines;
  docs now spell out the explicit-path rule and the permanent symlink
  install.
## [0.3.4] — 2026-09-21

### 🐛 Bug Fixes
- **Linux AppImage: WebKit GPU/EGL rendering is disabled inside the AppImage.** The
  AppImage now starts with software rendering to avoid the EGL error some systems hit on launch.

### 🔧 Maintenance
- **One place creates the GitHub release.** The release workflow now creates the draft release
  (with these notes) and uploads every platform's bundles to it; release-it only bumps, tags and
  pushes, so a release no longer ends up duplicated.
## [0.3.3] — 2026-09-21

### 🚀 Major Features
- **Edit a commit message in place.** Select a commit you have not pushed yet and double-click
  its message in the inspector, or use the pencil button or the graph's right-click menu. The
  summary and description open as the same two fields as the commit box, the description grows
  with the text and has a drag handle, and ⌘⏎ saves. The latest commit is amended message-only,
  so your staged and unstaged changes stay put; an older commit is rewritten together with the
  commits above it and needs a clean working tree. Commits already on a remote keep the button
  disabled. Undoable like everything else.

### ✨ Enhancements
- **Add a remote from the sidebar.** The Remotes header has a "+" and the empty state an
  "Add remote" button. Name it, paste the URL, and it is fetched right away so its branches show
  up. Remove was already there; add never made it in. (#26)

### 🐛 Bug Fixes
- **macOS stops asking for Desktop, Documents or Downloads access over and over.** The app bundle
  shipped without a code signature, so macOS could not hold on to your answer. The bundle is
  signed as a whole now: macOS asks once per installed version and remembers it. Expect one more
  prompt after this update, then quiet.

### 🔧 Internal
- **Release-it and a fixed CI upload path.** `pnpm release:*` bumps versions, promotes the
  changelog, tags, and opens a draft GitHub release; CI uploads bundles to that tagged release
  instead of orphan drafts.
## [0.3.1] — 2026-09-21

The Linux-graphics patch. 0.3.0's AppImage rendered everywhere except where
it mattered — Arch machines with no system EGL stack died on launch with
`EGL_BAD_PARAMETER`. This release bundles what the bundle was missing, and
the release pipeline that ships it now points at the right directories.

### 🐛 Bug Fixes
- **Obliterated the Arch Linux launch crash.** We now ship the missing EGL,
  OpenGL and graphics libraries plus the runtime dependencies inside the
  AppImage build, so CI-built artifacts render on systems that don't carry
  those libraries themselves. What was a dead-on-arrival window is now just
  an app that opens.

### 🔧 Internal
- Realigned the release workflow with the root monorepo layout and corrected
  the updater signing configuration. No user-facing behavior change beyond
  artifacts that actually build and update.

## [0.3.0] — 2026-09-21

The make-it-yours release. Home is now a real project launcher that finds
every repo on your machine, each repo can wear its own logo on its tab, your
app accent follows that logo, files open in proper center tabs with an
editor that tracks your unsaved work, and the whole product finally spells
its name right.

### 🚀 Major Features
- **Project launcher home.** We shipped the end of the lonely recents list:
  register one or more project directories and gitmoire recursively scans
  each for `.git` repositories — safety-bounded with dot-dir skips, descent
  pruning and runaway caps — then lists everything flat per directory, ready
  to open in one click. Recents stay, search covers both, and missing paths
  fail gracefully instead of exploding.
- **Per-repo project logos.** Every repository can now wear its own logo on
  its tab. Source it from any local file or pull an image straight out of
  the repo itself, preview it live in the new logo picker, and manage it
  from the repo row menu. Logos ship as validated data URLs in the Rust-owned
  registry, so they render identically in demo mode and never hit CORS walls.
- **Logo accent lock.** We unleashed the app's chameleon mode: the active
  repo's logo lends its dominant color to the app-wide accent, locked on by
  default with a per-repo escape hatch. Extraction skips transparency and
  near-black/white, clamps per light and dark base, guarantees WCAG-safe
  foreground contrast, and never touches surfaces, diff or graph colors.
  Switch repos and the accent follows; clear the logo or flip the lock and
  your own accent snaps back instantly, no reload.
- **Center-tabbed file editor with draft tracking.** Files now open in real
  center tabs with dirty-state awareness — your unsaved edits are tracked
  per file, so navigating away never silently eats your work.

### ✨ Enhancements
- **Rebrand polished to gleaming perfection: gitmoire.** Every user-facing
  surface now spells it lowercase, and the CLI answers to `gitmoire` with
  `gitmo` kept as a short alias, so existing muscle memory keeps working.

### 🐛 Bug Fixes
- **Exorcised the AppImage environment leak.** Children spawned inside the
  AppImage — the terminal PTY, git, ssh, editors, AI CLIs — used to inherit
  the runtime's `APPIMAGE`/`APPDIR`/`OWD` variables and mount-prefixed
  library path, breaking mise and friends. They now launch with a clean
  environment and behave exactly as they do outside the app.

### 🔧 Internal
- Fortified with comprehensive quality assurance: integration tests for the
  project registry, scan boundaries, path confinement and logo CRUD, plus
  unit coverage for accent extraction and the full resolver precedence
  matrix. Docs refreshed.

## [0.2.0] — 2026-09-18

The keyboard-first release. The ten git operations you reach for all day now
answer to single keys, the diff lets you pick hunks like a playlist, the
terminal finally right-clicks like a civilized app, and the whole product
is gitmoire now — new name, new wordmark, same 14 MB attitude.

### 🚀 Major Features
- **Single-key git flow.** We shipped the fastest way to drive gitmoire: `F`
  fetches all remotes, `L` pulls, `P` pushes, `A` stages all, `C` focuses the
  commit box (`Ctrl`/`Cmd` + `Enter` commits, `Escape` returns to the graph),
  `R` arms a reset you complete by picking the target commit on the graph,
  `M` merges a picked branch into the current one, `I` merges the current
  branch into a picked target, `D` discards unstaged changes after a confirm,
  and `Y` amends HEAD keeping the message while skipping hooks. Keys never
  fire while typing, in dialogs, the palette, the conflict resolver, a diff
  view or the terminal, and bare `p` in an open diff still moves to the
  previous change.
- **The fast keys keep their guards.** Discard and hard reset always confirm
  first, reset refuses to arm on a dirty tree, `Y` is blocked with a warning
  when it would rewrite commits already pushed upstream, and soft/mixed resets
  and merges stay undoable.
- **Live hunk pick mode in the diff.** The center diff for a single unstaged
  file now offers Old/New per hunk, so you keep exactly the hunks you want.
  Picks survive watcher-driven reloads via stable hunk ids, and reverting an
  old-picked hunk goes through the new `discard_hunk` engine op after a
  confirm.
- **File explorer in the inspector.** We launched a working-tree file listing
  backed by the new `repo_worktree_files` command, skipping `.git` and ignored
  paths, with a collapsed-by-default tree and a demo-mode fallback.

### ✨ Enhancements
- **Terminal right-click menu.** Right-clicking the integrated terminal was
  swallowed by the global context-menu guard. It now serves Copy, Paste,
  Select all and Clear backed by the xterm selection and clipboard APIs.
- **Design system overhauled.** New `Icon` export and `Wordmark` primitive,
  mono prop on inputs, `head`/`dashed` badge tones, sized spinner, and the
  font stack upgraded to Inter Variable — showcased in a new UI kit with
  unit-test coverage.
- **Rebrand unleashed: gitmoire.** Every user-facing surface now says
  gitmoire, and the CLI is `gitmoire` with `gitmo` kept as a short alias, so
  existing muscle memory keeps working.

### 🐛 Bug Fixes
- **Linux AppImage builds resurrected.** `linuxdeploy`'s strip choked on
  `.relr.dyn` sections and produced no artifact. Builds now route through
  `scripts/tauri-build.sh` with `NO_STRIP=1` — the bundle lands every time.

### 🔧 Internal
- Internal tooling updates. No user-facing behavior change.

## Earlier history

gitmoire was forked from an MIT-licensed project in September 2026; releases
before 0.2.0 belong to that project and are not listed here. See `LICENSE`.
