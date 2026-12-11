---
title: Herdr layout compatibility — `gitmoire add layout <repo>`
status: completed
author: richard
created: 2026-12-10
updated: 2026-12-10
---

# Herdr layout compatibility — `gitmoire add layout <repo>`

## Overview

Gallery Herdr layouts (https://herdr.dev/gallery) are Git repos shaped like a Herdr app home:
`layouts/<name>.json`, the `mods/<name>/` folders it needs, optionally `keys.json`, `RECIPE.md`,
`preview.png`, and topic `herdr-layout`. Today installing one is manual file-copying plus a
Claude Code statusline edit. This feature makes gitmoire the installer: one command resolves a
layout repo (owner/repo slug, git URL, or local path), clones it if remote, registers it in
gitmoire, installs it into the Herdr app home safely, verifies it with `herdr-app check`, and
switches to it. First acceptance fixture: `mortalius/herdr-of-the-storm` ("Herdr of the Storm").

## Evidence gathered (2026-12-10)

- `~/.config/herdr-app/AGENTS.md` (the app's own manual, rewritten on every start):
  - "Layouts and mods other people made" gives the install protocol: read the recipe and every
    file first; **tell the person if a mod reaches the network, runs programs (`exec`, `hc`), or
    reads files outside its own folder**; copy layout + mods into `layouts/` / `mods/` (leave
    recipe and preview out); **never overwrite** — rename on name clash (file/folder, layout `mod`
    names, and the mod's own `mods/<name>/` paths); merge a mod's `keys.json` into the person's,
    asking before replacing a key they already use; `herdr-app check` each mod, then
    `layout.switch {name}`.
  - Invalid files after an edit land in `<name>.error`; check for that after every write.
  - `herdr-app shot [file.png]` captures the window for visual verification.
  - Shipped layouts/mods are read-only (replaced on start); personal clones are the editable copies.
- `mortalius/herdr-of-the-storm` (read README.md + RECIPE.md + tree): layout
  `layouts/Herdr-of-the-Storm.json` + 14 mods (`hots-sidebar`, `hots-tabs`, `hots-pane`,
  `hots-chrome`, `hots-files`, `hots-preview`, `hots-confirm`, `hots-menu`, `hots-status`,
  `hots-pins`, `hots-notes`, `hots-mrs`, `hots-tools`, `hots-reopen`), built on Herdr App 0.1.20.
  Install extras beyond file copying:
  - Merge the `layout:Herdr-of-the-Storm` section of its `keys.json` into `keys.json`.
  - Claude Code statusline wrapper (required for card numbers): copy
    `extras/claude-code/herdr-statusline.sh`, or `herdr-statusline.ps1` on Windows-without-WSL
    (needs neither Git Bash nor `jq`), into `~/.claude/` and set `statusLine` in
    `~/.claude/settings.json` — **wrapping any existing statusLine as an argument, never replacing
    it; ask before changing that file**.
  - "What it runs" audit list (README): read-only `git`/`gh`, `hc machine`, `sh -c cat` of the
    statusline snapshot folder, `python3` (or PowerShell on Windows-native) for pins/MRs/Tools,
    `git credential fill` + GitLab API for the MRs tab, `hc get`/`read`, `ps`, `lsof`, `stat`,
    `tail`, `head`, `ls`, `find`, `rm` under `~/.cache/herdr-of-the-storm/context/`.
  - Copy method: stage the mod folder somewhere else on the same disk, then move it in whole —
    Herdr reads a new mod folder the moment it appears.
- This machine: `~/.config/herdr-app/` exists with personal layouts already installed
  (`arcade`, `main-pixel`, `over9k`, `pixel-hq`, `terminals`, `win98`), so collision handling is
  a live requirement, not a theory. No `AGENTS.local.md` exists yet.
- **Open environment fact:** `hc` and `herdr-app` are NOT on this shell's PATH (verified —
  `rtk hc --skill` / `rtk herdr-app --skill` both "program not found"), yet the app home and
  `herdr-app.sock` exist, so the app runs from somewhere else. Binary discovery is a real task
  in this plan, not an assumption. `~/.local/bin` here holds only claude/uv/vibe shims.
- gitmoire-side givens:
  - CLI parsing/dispatch lives in `src-tauri/src/cli.rs`: `parse_args` → `CliRequest`, headless
    verbs (wizards) run via `dispatch_headless` **before** the Tauri builder starts
    (`src-tauri/src/lib.rs` `run()`), so they work whether or not the app is already running.
    Subcommand namespaces exist (`worktree <sub>`, `_agent`, `_wizard <verb>`).
  - `HELP` text is `src-tauri/cli/help.txt`, embedded into the installed shim.
  - Clone: `core::remote::clone(url, into, branch, on_progress)` (libgit2 + account credential
    chain) and `resolve_clone_url` (owner/repo → `https://github.com/<o>/<r>.git`).
  - Projects: `core::projects::{list, add_directory, scan}` over `projects.json` in the app
    config dir (`core::accounts::CONFIG_DIR`, set in `lib.rs` setup; headless fallback already
    exists as `wizard::default_config_dir`). `add_directory` canonicalizes and dedupes;
    `scan`/`collect_repos` treat a root containing `.git` as a repo itself. TS mirror:
    `ProjectsState` in `packages/core/src/git/types.ts`.
  - Processes must go through `proc::hidden(program)` (Windows console-window rule, G31).
  - State-file writes use `core::store_file::write_atomic` / `preserve_corrupt`.

## Decisions locked with the user (2026-12-10)

1. **Full install + register.** `gitmoire add layout <repo>` accepts owner/repo slug, git URL, or
   local path; clones if remote; registers the source repo in gitmoire; installs layout + mods
   into `~/.config/herdr-app`; merges keys; runs `herdr-app check`; switches to the layout.
2. **Managed clone dir.** Remote clones live in gitmoire's app-config `herdr-layouts/<owner>-<repo>`.
   Local paths are used in place, never copied. `--into <dir>` overrides the destination.
3. **Registry + project dir.** A new layouts registry is added to `projects.json` (source, clone
   path, installed layout name, pinned commit, installed mods, keys merged) **and** the clone is
   registered via the existing `projects::add_directory`, so it appears on the Welcome/Projects
   screen. The registry is what later update/remove commands will use.
4. **Full HotS README install.** Includes the Claude Code statusline wrapper step: copy the
   right wrapper, wrap (never replace) any existing `statusLine`, ask before editing
   `~/.claude/settings.json`.
5. **Generic installer, HotS as the acceptance fixture.** Any gallery-shaped repo works; no
   HotS-specific code paths beyond its documented `extras/` contract.

## Command spec

```
gitmoire add layout <source> [options]
  <source>            owner/repo | git URL (https/ssh) | local path to a layout repo
  --layout <name>     which layouts/<name>.json to install (default: the repo's only layout;
                      error listing choices when there are several)
  -b, --branch <br>   branch to clone/check out (remote sources; existing clones are fetched)
  --into <dir>        clone destination override (default: <gitmoire config>/herdr-layouts/<owner>-<repo>)
  --dry-run           resolve, audit, and print the install plan; change nothing
  --yes               skip the audit confirmation and the ~/.claude/settings.json confirmation
  --no-switch         install and check, but do not switch the shown Herdr layout
  --force             allow replacing colliding keys.json bindings and reinstalling a source
                      already registered at a different commit
```

Behaviour, in order:

1. **Resolve source.** Local path → canonicalize, must contain `.git` or a `layouts/` folder.
   Slug/URL → `resolve_clone_url`. Clone into the managed dir if absent; if present, fetch and
   (with `--force`, or when clean) fast-forward; record the resulting commit SHA.
2. **Discover.** Enumerate `layouts/*.json` in the source; pick `--layout` or the single layout.
   Collect every mod the layout references (walk the layout tree's `content.mod` names plus the
   tab-block pane header mod), the repo's `keys.json` (if any), and `extras/` hooks.
3. **Audit.** Statically scan the mods-to-install for `exec(`, `hc(`, `fetch(`, `fs/promises`,
   `git credential`, and writes outside the Herdr app home; print the summary (program names,
   network use, credential use). In a TTY, require confirmation unless `--yes`. `--dry-run`
   stops here after printing the full plan.
4. **Register in gitmoire.** `projects::add_directory(clone_path)` so the repo shows in Projects.
5. **Install.** Stage each mod folder on the same disk, then move it whole into
   `<herdr-home>/mods/`; copy the layout JSON into `<herdr-home>/layouts/`. On any name clash
   with an existing layout/mod that is **not** this source's previous install, rename the new
   one (layout file, `mod` references inside it, and the mod's own `mods/<name>/` asset paths),
   per AGENTS.md. Never overwrite the person's existing files, and never touch shipped Herdr
   layouts/mods.
6. **Merge keys.** Merge the source `keys.json` sections (typically `layout:<name>`) into
   `<herdr-home>/keys.json`; colliding keys are kept (person's wins) and listed, unless `--force`.
7. **Extras (statusline).** If the source ships `extras/claude-code/herdr-statusline.*`: pick
   `.ps1` on Windows when Claude Code runs natively (no Git Bash/`jq`), else `.sh`; copy to
   `~/.claude/`; read `~/.claude/settings.json`, and — after confirmation unless `--yes` — set
   `statusLine.command` to the wrapper with any existing statusLine command preserved as its
   argument (existing file backed up first). If the file or `jq` situation is ambiguous, print
   the exact manual steps and continue.
8. **Record.** Write the registry entry (source input, canonical URL, clone path, commit SHA,
   source layout name, installed layout name, installed mod folders, keys sections merged,
   statusline action taken, timestamp) into `projects.json` via `write_atomic`.
9. **Verify.** For each installed mod run `herdr-app check <mod>`; check for `*.error` files
   after writes; then switch with `herdr-app do layout.switch {"name":"<installed>"}` unless
   `--no-switch` or Herdr is not running (print the command instead). `herdr-app shot` is used
   only when manually debugging, not by default.

Exit codes: `0` installed (or already installed at the same commit — idempotent no-op message),
`1` user-facing failure with the cause printed, `2` usage error (mirrors existing wizard codes).

## Phases

### Phase 1: Core engine — source resolution, discovery, audit (no install yet)
**Dependencies:** none. **Risk:** low.
- [ ] New `src-tauri/src/core/herdr_layout.rs`, tauri-free like `projects.rs` (explicit base
      dirs in, no `AppHandle`), following the `projects.rs` testability pattern.
- [ ] `resolve_source(input, managed_root, override_into) -> Source::{Local(PathBuf), Remote{url, dest}}`
      reusing `cli::resolve_clone_url`; slug/dir-name sanitization for `<owner>-<repo>`.
- [ ] `ensure_clone(source, branch)`: `remote::clone` when absent; fetch + ff-only fast-forward
      when present and clean (dirty clone → error, never force); return HEAD SHA.
- [ ] `discover_layouts(repo) -> Vec<LayoutInfo { name, path, mod_refs }>`: parse each
      `layouts/*.json`, walk block/header mod references; error when a referenced mod folder is
      missing from the source `mods/`.
- [ ] `audit(mods) -> AuditReport { exec_programs, uses_network, uses_credentials, writes_outside_home }`:
      regex scan of `main.js`/`link.js`/supporting `.js` for `exec(`, `hc(`, `fetch(`, `fs/promises`,
      `credential`. Pure function, unit-tested with fixtures.
- [ ] Unit tests: slug/URL/path resolution table, dirty-clone refusal, missing-mod error,
      audit detector hits on synthetic snippets (including HotS-like `git credential fill`).

### Phase 2: Registry in `projects.json`
**Dependencies:** Phase 1. **Risk:** low.
- [ ] `InstalledHerdrLayout` in `core/types.rs` + `herdr_layouts: Vec<InstalledHerdrLayout>` on
      `ProjectsState` with `#[serde(default)]` (old `projects.json` files must still load).
- [ ] `projects::register_herdr_layout(base, entry)` (dedupe by canonical clone path; replace
      entry on reinstall) and read-through via existing `list`.
- [ ] TS mirror: extend `ProjectsState` in `packages/core/src/git/types.ts` (+ demo defaults in
      `src/core/demo.ts` if the type is constructed there).
- [ ] Test: old-format `projects.json` (no `herdr_layouts` key) loads; round-trip preserves entry.

### Phase 3: Herdr home install — staging, collisions, keys merge
**Dependencies:** Phases 1–2. **Risk:** medium (writes into a live app's home while it runs).
- [ ] `herdr_home()`: `HERDR_APP_HOME` override, else `~/.config/herdr-app`
      (`XDG_CONFIG_HOME` on Linux, `%USERPROFILE%\.config` on Windows) — same resolution the app uses.
- [ ] `plan_install(...) -> InstallPlan { layout_file, mods: [{src, dest_name, renamed_from}],
      keys_merges, collisions }`; pure, unit-tested, and what `--dry-run` prints.
- [ ] Collision rename: free name = `<name>-<owner>` then `<name>-<owner>-2`…; rewrite layout
      `mod` names and each mod's own `mods/<name>/` asset paths (AGENTS.md rule).
- [ ] `apply_install(plan)`: stage each mod in a temp sibling on the same volume, move whole into
      `mods/`; copy layout JSON; re-check `layouts/<name>.error` / `mods` after each write and
      roll back **only this install's** files on failure (person's files are never touched).
- [ ] `merge_keys(person_keys, source_keys, force) -> { merged, skipped_collisions }`: section-wise
      merge; existing bindings win unless `--force`.
- [ ] Integration tests against a temp Herdr home: fresh install, collision rename (pre-create
      `layouts/main.json`-style clash), keys collision kept + reported, rollback on bad layout JSON.

### Phase 4: Extras contract — Claude Code statusline wrapper
**Dependencies:** Phase 3. **Risk:** medium (edits the person's `~/.claude/settings.json`).
- [ ] `extras/claude-code/herdr-statusline.{sh,ps1}` recognition (the documented gallery extras
      shape; generic enough for other layouts shipping the same path).
- [ ] Platform pick: `.ps1` when `cfg(windows)` and no `jq` on PATH (Windows-native Claude Code);
      otherwise `.sh`. Copy to `~/.claude/`, `chmod +x` on unix.
- [ ] settings.json edit: parse JSON, back up to `settings.json.bak-<ts>`, set
      `command = "<wrapper> [<existing command+args>]"` preserving any existing statusLine as the
      wrapper's argument, keep `refreshInterval` (default 5). Malformed existing JSON → print
      manual steps, change nothing, continue the install.
- [ ] Confirmation gating: prompt in TTY unless `--yes`; non-TTY without `--yes` prints the steps
      and skips the edit (install still succeeds, registry records `statusline: "skipped"`).

### Phase 5: CLI wiring — `gitmoire add layout`
**Dependencies:** Phases 1–4. **Risk:** low.
- [ ] `CliRequest::AddLayout { source, layout, branch, into, dry_run, yes, no_switch, force }`
      + `parse_add_layout_flags` in `cli.rs`, following `parse_worktree_flags` strictness
      (unknown flags → `None` → usage error; `-h/--help` → help).
- [ ] Headless dispatch: add `"add"` to `is_wizard_invocation`'s set and handle `AddLayout` in
      `dispatch_headless` **before** the Tauri builder (like wizards), so it works with the app
      open or closed. It is deliberately NOT a wizard-verb for the frontend: no `ipc.ts` /
      `App.tsx` `CliRequest` variant needed in v1 — but `parse_args` reaching it in `lib.rs`
      setup must not queue a half-handled request (dispatch guarantees this; add a test).
- [ ] Runner in `herdr_layout.rs` (`run_add_layout(opts, config_dir, herdr_home, out) -> i32`)
      printing the audit, plan, and per-step results; wires Phases 1–4 + registry write.
- [ ] `src-tauri/cli/help.txt`: document `gitmoire add layout <repo> [options]` (this text ships
      inside the installed shim, so it must be right).
- [ ] Parser tests mirroring the worktree/commit suites in `cli.rs`.

### Phase 6: Binary discovery, check, and switch
**Dependencies:** Phase 5. **Risk:** medium (binary not on PATH on this machine — see Evidence).
- [ ] `find_herdr_app()`: PATH → `HERDR_APP_HOME` sibling → `~/.local/bin/herdr-app` (macOS
      bundle symlink, per AGENTS.md) → `ai_cli::search_path` patterns from `editors.rs`.
      Same treatment for `hc` if needed (check/switch only need `herdr-app`).
- [ ] After install: `herdr-app check <each installed mod>` via `proc::hidden`; any failure →
      print the exact error, leave files in place (Herdr keeps last-good), exit 1, registry entry
      marked `check_failed` (do not switch).
- [ ] Switch: probe `herdr-app status`; if running and not `--no-switch`, run
      `herdr-app do layout.switch '{"name":"<installed>"}'`; if not running, print that command.
- [ ] Verify no `*.error` files appeared in the Herdr home from this install.

### Phase 7: HotS acceptance run on this machine + docs
**Dependencies:** Phase 6. **Risk:** low (manual verification; the risky automation is done).
- [ ] `gitmoire add layout mortalius/herdr-of-the-storm --dry-run` → review audit output against
      README "What it runs"; then real run with `--yes` declined appropriately at the
      `~/.claude/settings.json` prompt (inspect the backup + wrapped command by hand).
- [ ] Confirm against RECIPE "Done when": hero cards in the left sidebar; `layout:Herdr-of-the-Storm`
      keys merged without clobbering existing bindings; switch took effect; repo visible in
      gitmoire Welcome/Projects; registry entry shows the pinned SHA. `herdr-app shot` to eyeball.
- [ ] Re-run the same command → idempotent "already installed at <sha>" (or `--force` update path).
- [ ] Docs: `DECISIONS.md` entry (managed dir + registry rationale), `CHANGELOG.md` Unreleased
      line, `AGENTS.md` CLI section mention if the command table lists verbs there.

## Architecture decisions

- **Headless like the wizards, not a GUI request.** `dispatch_headless` runs before the Tauri
  builder, so `add layout` works when gitmoire is closed, open, or a second instance — same as
  `commit`/`worktree`. A `CliRequest` frontend variant would force GUI feedback plumbing for a
  terminal-shaped operation (clone + file copies + prompts). Consequence: no in-app UI in v1.
- **Core fn is tauri-free with explicit base dirs** (the `projects.rs` pattern), so the whole
  install is integration-testable against temp dirs, and `test_api` can expose it later.
- **Registry in `projects.json`, separate field, `#[serde(default)]`.** One store for project
  directories + layouts; old files keep loading; `projects_list` surfaces it for free.
- **Managed clone dir under the app config dir**, registered via the existing
  `add_directory` — the repo is a first-class gitmoire project (browseable, clonable-updatable),
  not a hidden cache. Local sources register in place.
- **Stage-then-move whole mod folders**, per the HotS README: Herdr hot-reloads a mod folder the
  moment files appear in it; a half-copied folder can flash errors or dock a broken mod.
- **Never overwrite, rename instead** (person's layout/mod, shipped Herdr files, existing keys
  bindings). The only file we ever rewrite in place is the person's `keys.json` merge result and
  `~/.claude/settings.json` (backed up first, existing statusLine wrapped, never replaced).
- **Reuse, don't reimplement:** `resolve_clone_url` (cli.rs), `remote::clone` credential chain,
  `store_file::write_atomic`, `proc::hidden`, `ai_cli::search_path` idioms.

## Risks and mitigations

- `herdr-app`/`hc` not on PATH (true on this machine) → Phase 6 discovery chain; if still not
  found, install + check-skip with the exact manual commands printed, exit 0 with a loud warning
  (never fail a completed install over discovery).
- Installed mods are trusted code with full `exec`/network (AGENTS.md) → mandatory audit print +
  TTY confirmation (`--yes` to skip); `--dry-run` shows everything before anything changes.
- Half-installed state if Herdr errors mid-copy → stage-then-move, per-file `*.error` checks,
  rollback limited to this install's files, registry written only after successful apply.
- `~/.claude/settings.json` corruption → backup copy first, JSON-parse before edit, wrap-don't-
  replace, malformed file → manual instructions, no edit.
- Version drift: HotS built on Herdr App 0.1.20 — `herdr-app check` is the gate; a failed check
  blocks the switch and is reported verbatim rather than silently force-switching.
- Name collisions with the person's own layouts/mods (this machine already has 4 personal
  layouts) → rename-never-overwrite, with the installed name recorded in the registry.
- `ProjectsState` schema change breaking older/newer reads → `#[serde(default)]` field; corrupt
  store handling already exists (`preserve_corrupt`).
- Windows path quirks (`.ps1` wrapper, forward slashes in `statusLine.command`, long icon trees
  in `hots-files`) → platform pick in Phase 4; same-volume staging avoids cross-device moves.

## Acceptance criteria

- [ ] `gitmoire add layout mortalius/herdr-of-the-storm` clones into
      `<gitmoire config>/herdr-layouts/mortalius-herdr-of-the-storm`, registers it as a gitmoire
      project directory, and the repo appears on the Welcome/Projects screen.
- [ ] The audit summary printed before install matches the README "What it runs" list
      (`git`, `gh`, `hc`, `python3`/PowerShell, `git credential fill`, GitLab API).
- [ ] `Herdr-of-the-Storm` layout + all 14 `hots-*` mods install into `~/.config/herdr-app`;
      `herdr-app check` passes for every mod; no `*.error` files result from the install.
- [ ] Existing personal layouts (`main`, `arcade`, `pixel-hq`, …) and existing `keys.json`
      bindings are byte-identical afterwards except for the added `layout:Herdr-of-the-Storm`
      section; colliding bindings are reported, not replaced (without `--force`).
- [ ] `~/.claude/settings.json` gains the wrapper with any prior statusLine preserved as its
      argument and a backup alongside; after the first Claude Code answer, card numbers
      (model/context/cost) and status-bar limits appear.
- [ ] The shown Herdr layout switches to Herdr-of-the-Storm (or the exact
      `herdr-app do layout.switch …` command is printed when Herdr isn't running / `--no-switch`).
- [ ] `projects.json` registry entry records source, clone path, installed layout name, and
      pinned commit SHA; re-running the command at the same SHA is an idempotent no-op.
- [ ] `--dry-run` changes nothing on disk (no clone, no copies, no registry write).
- [ ] A second gallery-shaped repo (e.g. one of the already-present personal layouts' upstreams)
      installs through the same code path with no HotS-specific branches.
- [ ] `cargo test` (cli parser + herdr_layout + projects-registry suites) and `pnpm typecheck`
      pass; `cargo fmt --check && cargo clippy --all-targets -- -D warnings` clean.

## Files that will change

- `src-tauri/src/core/herdr_layout.rs` (new) — resolution, clone/fetch, discovery, audit,
  install plan/apply, keys merge, extras/statusline, runner.
- `src-tauri/src/core/types.rs` — `InstalledHerdrLayout`, `ProjectsState.herdr_layouts`.
- `src-tauri/src/core/projects.rs` — `register_herdr_layout`, registry read/write tests.
- `src-tauri/src/cli.rs` — `CliRequest::AddLayout`, `parse_add_layout_flags`, headless dispatch.
- `src-tauri/cli/help.txt` — `add layout` usage (ships inside the CLI shim).
- `packages/core/src/git/types.ts` — TS mirror of the registry types.
- `src/core/demo.ts` — only if `ProjectsState` is constructed there.
- `src-tauri/src/lib.rs` — `test_api` export for the new core fns (integration tests).
- `DECISIONS.md`, `CHANGELOG.md` — decision record + Unreleased entry.

Explicitly NOT changing in v1: `src/app/App.tsx` / `src/core/ipc.ts` (no GUI request variant),
the Welcome/Projects UI (the repo shows up via existing project scanning), Herdr's own files.

## Out of scope (follow-on potion candidates)

- `gitmoire layout list | update | remove | switch` (the registry is designed for them).
  Implemented 2026-12-11: same headless dispatch; `remove` keeps shared/edited files,
  keys, statusline, and the clone unless `--force`/`--purge-clone`.
- In-app gallery browser / one-click install from Settings.
- Resolving `herdr.dev/layouts/<owner>/<name>` gallery page URLs (v1 accepts the repo slug/URL
  those pages link to; page-scraping is a later resolver).
  Implemented 2026-12-11 without scraping: slug tail after `--` is the in-repo subdir.
- Codex/pi/opencode integrations from HotS (`agent-integrations.sh`) — README marks them
  optional; the statusline wrapper is the required extra.
- Publishing/sharing a layout from gitmoire.

## Open questions

- None blocking. Two defaults chosen here, flag now if wrong: (1) `--yes` is the only skip for
  both confirmations (audit + claude settings) — no separate `--yes-statusline` flag;
  (2) a failed `herdr-app check` leaves files installed but unswitched with exit 1, rather than
  rolling back — Herdr keeps serving the last-good layout either way, and the error file says why.
