# AGENTS.md — gitmoire Desktop App Guide & Multi-Agent Harness

> For product vision see `PRODUCT.md`, for gotchas/decisions see `DECISIONS.md`, for testing/release/history see `MEMORY.md`, for active sprint tasks see `TASKS.md`.
> **Scope: `apps/desktop` only.** `apps/website` (Astro marketing site) is out of scope and stripped from this doc.

## Multi-Agent Harness & Agent Registry (Silicon Valley Cast)

gitmoire uses a multi-agent harness configured with the Silicon Valley cast. Subagents are discovered natively from `.agents/agents/<slug>/agent.md`.

| Agent | Slug | Role | Core Responsibility | Key Tools / Skills |dsfa
| :--- | :--- | :--- | :--- | :--- |
| **Jared** | `jared` | Orchestrator | Maintains battle plans (`.hocus/_potions/*.md`), tracks task dependencies, and delegates discrete work packages to subagents with exact context. | `invoke_subagent`, `send_message`, `/jared-orchestrate` |
| **Richard** | `richard` | Planner | System architecture, algorithmic correctness, drafting comprehensive battle plans, ensuring clean separation between Rust engine and TypeScript domain. | `view_file`, `write_to_file`, `/richard-draft-potion` |
| **Gilfoyle** | `gilfoyle` | Reviewer & Systems | libgit2 safety, memory safety, keyring security, audit of diff/conflict edge cases, cynical performance reviews. | `run_command`, `/gilfoyle-pr-review`, `/gilfoyle-codebase-review` |
| **Dinesh** | `dinesh` | Feature Dev | React components, Tailwind styling, Zustand store interactions, keyboard navigation, and IPC bridge consumption. | `edit`, `write`, `run_command`, `/dinesh-pr-open`, `/dinesh-pr-feedback` |
| **Erlich** | `erlich` | Product Strategist | Release notes, `PRODUCT.md` evolution, `CHANGELOG.md` curation, documentation clarity, and keeping marketing alignment crisp. | `write`, `read`, `/erlich-readme`, `/erlich-changelog`, `/erlich-update-product` |
| **Jian-Yang** | `jian-yang` | QA & Tester | Vitest edge cases, Cargo git-engine integration tests, and Playwright synthetic demo validations. | `run_command`, `read`, `/jianyang-smart-test` |
| **Gavin** | `gavin` | Executive | Maintaining and rendering `dashboard.html` to visualize harness readiness, agent states, active potions, and system metrics. | `write`, `read`, `/gavin-render-dashboard` |
| **Laurie** | `laurie` | Configurator | Enforcing exact schema alignment across Antigravity, Claude Code, Cursor, OpenCode, Codex, and Copilot. | `read`, `write`, `run_command`, `/laurie-resolve-config` |

### Specialized Repository Skills (`.agents/skills/`)
- `gitmoire-tauri-command`: Rust engine command scaffolding, `blocking()` wrapper, typed IPC bridge in `ipc.ts`, demo mode mock.
- `gitmoire-ui-component`: Token-based component generation with Radix primitives, forwardRef, CVA, and tooltip invariants.
- `gitmoire-zustand-store`: Feature store architecture with explicit view-preferences vs transient state boundaries.
- `gitmoire-git-engine-test`: Rust engine integration tests against real temporary git repositories via `test_api`.

### Active Guardrails & Spells (`_spells/`)
- `no-inline-comments`: Strictly forbids inline comments and docstrings in code files.
- `no-raw-hex-colors`: Blocks hardcoded hex colors; CSS variables from `tokens.css` required.
- `no-bare-command-new`: Requires `proc::hidden(program)` for process execution on Windows.
- `no-in-app-pr-review`: Preserves the non-goal status of in-app pull request review workflows.
- `tauri-command-signature`: Standardized pattern for native IPC endpoints.
- `design-system-component`: Standardized pattern for Radix/CVA tokenized UI primitives.


## Monorepo Layout (desktop only)

```
gitmoire/
├── AGENTS.md · PRODUCT.md · DECISIONS.md · MEMORY.md
├── package.json               ← root scripts, pnpm workspace root
├── pnpm-workspace.yaml        ← apps/desktop, packages/*
├── tsconfig.base.json         ← strict TS + path aliases
├── vitest.config.ts           ← unit tests at repo root (tests/unit)
├── apps/desktop/              ← THE app (@darkmagicstudios/desktop — package name pending rename)
│   ├── index.html · vite.config.ts · tailwind.config.ts · postcss.config.js
│   ├── src/                   ← React frontend (see § Frontend)
│   └── src-tauri/             ← Rust engine (see § Rust Engine)
├── packages/core/             ← @darkmagicstudios/core — pure TS domain (no React)
│   └── src/
│       ├── git/types.ts       ← serde-mirrored domain types (CommitInfo, FileDiff…)
│       ├── graph/layout.ts    ← incremental commit-graph lane layout (GraphLayout)
│       ├── diff/wordDiff.ts   ← LCS word-level diff
│       ├── conflicts/parse.ts ← conflict-marker parser + serializer (lossless)
│       ├── forge/             ← remote.ts, shared.ts, types.ts, provider.ts, providers/{github,gitlab,bitbucket}.ts, pullRequestUrl.ts, webUrl.ts
│       └── ai/                ← types, providers, capabilities, models, cliAgents, style, review
├── packages/design-system/    ← @darkmagicstudios/design-system
│   └── src/
│       ├── tokens.css         ← ALL colors/spacing as CSS vars (dark + light)
│       ├── tailwind-preset.ts ← maps tokens → Tailwind utilities; keyframes
│       ├── lib/cn.ts          ← clsx + tailwind-merge
│       └── components/        ← Button, Input, Dialog, DropdownMenu, Tooltip/Hint, HoverCard, Tabs, Select, Switch, Checkbox, Badge (forwardRef), Kbd, Spinner, Separator, Logo
├── packages/dark-magic-avatars/   ← @dsmorais/dark-magic-avatars — PUBLIC npm package (ESM, tsc → dist/). SVG wizard parts, sanitize/seed/random, WizardAvatar + unstyled WizardBuilder. App aliases it to src/; src/features/agents/wizard/{types,palette,parts,sanitize,WizardAvatar} are thin re-exports. Relative imports need `.js` extensions (NodeNext). Upstream lives at github.com/davidsmorais/dark-magic-avatars (~/Projects/dark-magic-avatars); publish from there and mirror changes here
├── docs/                      ← Architecture, UI-Guidelines, Development, Contributing, Roadmap, Coding-Standards
├── tests/
│   ├── unit/                  ← vitest: graphLayout, wordDiff, conflicts
│   └── e2e/                   ← Playwright vs browser DEMO MODE (no native build needed)
├── scripts/generate-icons.mjs ← zero-dependency PNG icon generator
└── .github/                   ← issue/PR templates only (no CI; builds run in gitmoire-releases)
```

**Import aliases**: `@/` = `apps/desktop/src`; `@darkmagicstudios/core` and `@darkmagicstudios/design-system` resolve to package **sources** (vite alias + tsconfig paths — no build step).

## Commands (run from repo root unless stated)

| Command | Purpose |
| --- | --- |
| `pnpm install` | install workspace deps |
| `pnpm tauri:dev` | full desktop app, hot reload both sides |
| `pnpm dev` | frontend only in browser — **demo mode** |
| `pnpm typecheck` / `pnpm test` | TS across packages / vitest unit tests |
| `pnpm lint` | Biome linter (`biome.json`) over `src/`, `tests/`, `packages/*/src`; formatter is disabled (existing code is not uniformly formatted), many rules are warnings |
| `pnpm test:e2e` | Playwright against demo mode |
| `cd apps/desktop/src-tauri && cargo test` | git engine integration tests (real temp repos) |
| `pnpm tauri:build` | release bundles (.app + .dmg in `src-tauri/target/release/bundle/`) |
| `pnpm release:patch` / `:minor` / `:major` | release-it bumps + tags + pushes; then `pnpm run deploy` in gitmoire-releases builds all platforms into a draft release |
| `pnpm release:build` / `:upload` / `:local` | local Tauri build and/or `gh release upload` for current version |
| `pnpm release:publish` | mark GitHub release non-draft |
| `pnpm install:mac` | copy built .app → /Applications and launch |
| `pnpm release:mac` | build then open the dmg folder |
| `pnpm icons` | regenerate placeholder icons (then `tauri icon` for .icns/.ico) |

**Build gotchas:**
- Quit running app before `tauri:build` — .dmg bundler flaky while app runs (.app still builds).
- `source ~/.cargo/env` before cargo (rustup toolchain).
- With updater `createUpdaterArtifacts` on, `tauri build` exits 1 AFTER producing .app unless `TAURI_SIGNING_PRIVATE_KEY=$(cat ~/.tauri/gitmoire.key)` + empty `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` exported — .app still usable via `pnpm install:mac`.
- Linux AppImage: `tauri dev` never bundles — use `pnpm tauri:build` (wrapper exports `NO_STRIP=1`; without it linuxdeploy's old `strip` chokes on Arch `.relr.dyn` sections and no `.AppImage` is produced). Same updater-signing exit-1 rule as macOS applies — the wrapper tolerates it once the `.AppImage` exists.
- Root pnpm scripts must run **from repo root**; background shells don't persist `cd`.
- Rust fmt/clippy are CI gates: `cargo fmt --check && cargo clippy --all-targets -- -D warnings`.
- macOS bundles are ad-hoc signed (`bundle.macOS.signingIdentity: "-"`, DMS-012) so macOS TCC folder consent persists once per installed version instead of re-prompting every launch; `release.yml` verifies **every** produced `.app` with `codesign --verify` (no `APPLE_*` secrets needed for ad-hoc). Developer ID + notarization stay the future path for cross-update persistence.

## Rust Engine — `apps/desktop/src-tauri/src/`

```
main.rs / lib.rs      ← builder: plugins(dialog, opener), setup sets accounts::CONFIG_DIR, manage(TerminalState, WatcherState), ~80 commands, pub mod test_api
commands.rs           ← THIN Tauri layer; every git op via blocking() → spawn_blocking (incl. paths_exist → Vec<bool>); projects: projects_list/add_directory/remove_directory/scan/set_logo/clear_logo, repo_images, image_data_url; commit: commit_create/commit_amend/commit_amend_message/commit_revert; atomic: workdir_units/commit_batch; remote: remote_list/remote_add/remote_edit/remote_remove/remote_fetch/remote_pull_preview/remote_pull/remote_pull_branch/remote_push/remote_push_tag
error.rs              ← AppError → {code, message}; codes: conflict/auth/not_found/…
state.rs              ← recent repositories JSON (app config dir)
orchestra.rs          ← agent orchestration bus: append-only JSONL log in <config>/orchestration/messages.jsonl; headless `gitmoire agent start|notify|inbox|wait|plan|status` (dispatched as `_agent` before Tauri starts); app tail thread (400ms, heartbeat file) emits `orchestra-message`; commands orchestra_drain/send/history/write_file/skill_status/install_skill; skill source in `skills/gitmoire-orchestration/SKILL.md`
terminal.rs           ← real PTY per session (portable-pty), events term-data-{id}/term-exit-{id}
watcher.rs            ← notify-debouncer-mini (400ms) → "repo-changed"; filters .git noise, keeps HEAD/index/refs/packed-refs, skips *.lock
http.rs               ← AI/HTTP proxy (reqwest, rustls) — keeps CORS + keys out of webview
forge.rs              ← forge_request(repoPath, host, request) — looks up connected account (repo-bound first via gitmoire.accounts, then host default), injects auth per provider, forwards via http.rs; host must equal remote host or api. subdomain (dot-anchored); 6 module tests
proc.rs               ← EVERY child process via proc::hidden(program) adds CREATE_NO_WINDOW on Windows (G31); scan test fails on bare Command::new
account_check.rs      ← re-verifies stored token (GitHub /user + expiry header, GitLab personal_access_tokens/self, Bitbucket 2.0/user); only 401 flips verified=false
cli.rs                ← `gitmoire` CLI (alias `gitmo`): `open [path]`, `clone [-b branch] <url|owner/repo>` (prefills in-app dialog), --help; shim cli/gitmoire.sh (.cmd on Windows) + gitmo alias; install dest /usr/local/bin then ~/.local/bin; Windows adds %LOCALAPPDATA%\gitmoire\bin to USER Path via hidden PowerShell; single-instance forward; shims are re-synced on startup/status (outdated flag), Windows also gets extensionless sh shims for Git Bash, `orchestra_cli` returns the shim dir (or a private one in <config>/orchestration/bin) + exe for agent env (GITMOIRE_CLI, GITMOIRE_PATH_PREPEND prepended to PATH by term_create); `_agent` attaches to the parent console on Windows (use the shim, not the exe, from PowerShell); 7 tests
editors.rs            ← OPEN IN EXTERNAL EDITOR: static EDITORS list (VS Code, Cursor, Zed, etc.); detect() via ai_cli::search_path + /Applications fallback + Flatpak wrappers; open() re-detects allowlist; 4 tests
ai_cli.rs             ← installed AI-CLI transport: detect (which_in over augmented PATH + login-shell fallback) + run (allowlisted binaries, {OUTPUT_FILE} → temp file, NO_COLOR/TERM=dumb, kill-on-timeout) + streaming review runs (cwd, line events, cancel by run id); 8 tests
core/
├── types.rs          ← serde structs mirroring @darkmagicstudios/core (camelCase rename_all)
├── repo.rs           ← open/discover/init/info/status (discover refuses missing path), upstream divergence, get/set config, ref_fingerprint (state+HEAD+refs sorted)
├── projects.rs       ← project-directory registry (projects.json) + bounded recursive .git scan (find_git_repos: skips dot-dirs, prunes into a found repo, caps 20k dirs/2k repos); repo_images; image_data_url (data URL ≤2MB, workdir-confined); tauri-free (takes an explicit store base dir so test_api drives it)
├── history.rs        ← revwalk pagination + search/author/branch filters, ref decorations, search(HistorySearchQuery) → HistorySearch{matches, truncated} cap 1000; stashes injected from refs/stash reflog (skip helper parents, single-parent display); CommitInfo.on_remote resolved by ONE batched revwalk per remote tip over the page (fail-closed on ref/revwalk errors)
├── stage.rs          ← stage/unstage file+all, HUNK ops (patch split + apply via isolated_hunk_patch G45), LINE ops (single_line_patch), discard_file/all + discard_staged_file/all → leftovers
├── lfs.rs            ← Git LFS awareness (G54): `snapshot` (detected/available/version/changed LFS paths), `unconfirmed` + `ensure_confirmed` (commit guard → `lfs_unconfirmed`), `refuse_partial_staging` (hunk/line → `lfs_unsupported`), CLI staging helpers, best-effort `smudge_after_checkout`
├── commit.rs         ← commit (merge-aware parents), amend (folds the index tree), amend_message (message-only: keeps the commit's OWN tree + author/committer + parents and routes through sign::create_commit), revert (mainline 1 for merges)
├── sign.rs           ← config-driven signing: reads commit.gpgSign/gpg.format/user.signingKey/gpg.program/gpg.ssh.program; create_commit = signed-or-plain chokepoint (commit_create_buffer → signer → commit_signed → manual HEAD update); 60s timeout; failures block commit
├── branch.rs         ← list(+ahead/behind), create/delete/rename, checkout (remote→local: create tracking or fast-forward stale local via fast_forward_and_checkout), merge (ff/normal/conflicts; no_ff flag G25), rebase(+continue/abort), cherry-pick (+record_origin trailer), cherry_pick_many, rebase_interactive (in-memory cherrypick chain, cap 500, abort untouched; pick/reword/squash commits route through sign::create_commit so rewrites stay signed), reset soft/mixed/hard
├── remote.rs         ← credential chain, add + edit (shared normalize_remote_name + URL-scheme allowlist), fetch/pull/push(+branch)/clone, pull mode rebase/merge (follows pull.rebase), push no-op when tip == tracking ref (G40), pull_branch (ff-without-checkout), push_tag, credential_approve, checkout_remote_ref (PR checkout via point_branch_and_checkout), read_account_bindings
├── accounts.rs       ← multi per host keyed (host, username): tokens in OS keyring service "gitmoire" (Linux: sync-secret-service + crypto-rust), entry "acct:<host>:<username>"; metadata accounts.json; one default per host; candidates(host, preferred) ordering; 7 tests
├── ai_keys.rs        ← AI keys in same keyring namespace "ai:<provider>"; empty = delete
├── misc.rs           ← stash (list/create/apply/pop/drop; stash_paths builds 3 trees in-memory G37), tags, submodules; stash_files + stash_restore_files; CommitFileInfo.source_oid
├── stats.rs          ← STATS INDEX (DMS-582, G53): per-repo SQLite cache in <config>/stats (commits, commit_files, meta); index(base, repo, cancel, progress) is incremental + resumable and validates the cached tip is an ancestor of HEAD (else rebuild); mailmap + linguist-vendored/generated + lockfile exclusion; repo_stats(query since/until/excludeMerges) → activity, contributors, hotspots, single-author files, makeup; history() milestones; user_stats(repos, emails) aggregates across indexed repos
├── agent_runs.rs     ← agent run log (<config>/agent_runs.sqlite): record/finish/usage with per-agent/repo/kind/day rollups; written by the orchestra engine and agent review via ipc.agentRunRecord/agentRunFinish
├── review_store.rs   ← local review drafts (<config>/reviews/<fnv(repo)>.json): load/save per repository, object validation, 40-session and 8 MB caps, atomic tmp+rename; test_api-free
├── worktree.rs       ← linked worktrees: list (main first), add (sanitized name, refuses held branch), rename (git worktree move), remove (refuses dirty unless force), prune, checked_out_elsewhere guard, fingerprint_parts; G34 traps
├── blame.rs          ← blame_file(path, file, rev) → FileBlame {lines, hunks}; rev None = working copy (blame_buffer), rev Some = revspec; NUL + 5MB guards; author via repo.find_commit ONCE per oid (never final_signature G44)
├── diff.rs           ← FileDiff w/ hunks+lines, contextLines, commit_diff (first-parent, rename), commit_files (metadata only), commit_file_diff (ONE file via pathspec), image diffs (base64), staged_patch_text
├── conflict.rs       ← conflict list/read/resolve (write + index.add_path)
└── atomic.rs         ← AI ATOMIC COMMITS: workdir_units (HEAD→workdir inventory; modified text files expose one unit per hunk, new/deleted/binary files one whole-file unit) + commit_batch (resets index to HEAD, stages each plan's units — hunks via stage::stage_hunk_in_repo with a per-file staged-count offset, whole files via add_path/remove_path — then one sign::create_commit per batch entry); 4 integration tests
```

**Credential chain** (`remote.rs` `make_callbacks`, in order):
1. App **accounts** matched by remote host (repo-bound first via thread_local prime_account_bindings, then host default, then remaining) — one per retry
2. SSH agent → `~/.ssh/id_ed25519`/`id_rsa`
3. `git credential fill` subprocess (GIT_TERMINAL_PROMPT=0)
4. libgit2 credential_helper → default. Retry-guarded (>6 → descriptive error); refused account names expiry and marks unverified.

**Engine conventions:**
- Conflict-pausable ops return `OpOutcome { status: "ok"|"conflicts"|"up_to_date"|"fast_forward", message }` — never error for conflicts.
- Command args are **camelCase** matching TS (`#![allow(non_snake_case)]`).
- Every new engine function gets integration test in `tests/git_engine.rs` via `gitmoire_lib::test_api`.
- Destructive ops verify outcomes (discard → leftover paths).
- Projects/logos: `projects.json` (app config dir) holds registered project directories + per-repo logos; logos are `data:image/...` URLs ≤2MB, validated at the persistence boundary on write; `image_data_url(path, Some(repoPath))` canonicalizes and confines reads to the repo workdir (rejects `..`, absolute-path base-discard, out-of-repo symlinks); a corrupt store is backed up to `projects.json.bak` and reset. Scan is iterative `std::fs` (no walkdir), skips dot-dirs, prunes descent inside a found repo, caps 20k visited dirs / 2k repos.

## Frontend — `apps/desktop/src/`

```
main.tsx · app/App.tsx        ← providers, MemoryRouter, splash→welcome (or /repo via CLI), ConfirmHost, Toaster, zoom shortcuts
app/SplashScreen.tsx          ← animated logo draw, 600ms floor / 1.6s fallback, reduce-motion skips
app/globals.css               ← tokens import (RELATIVE path!), scrollbars, hljs palette
core/ipc.ts                   ← THE typed IPC boundary — only place calling invoke(); demo fallback per command; openExternal; listen() wrapper
core/demo.ts                  ← deterministic 400-commit synthetic repo for demo mode
components/                   ← RepoTabs (overflow-x-auto scrollbar hidden, wheel deltaY → horizontal, per-repo logo before the label, right-click Set/Remove logo, extraActions slot, window controls always render in-strip), Toolbar (fetch/pull/push split-button, undo/redo, Open in Editor split-button, collapsible agent-tabs group for the current repo, stash + POP), RepoSwitcher, CommandPalette (cmdk), Avatar (Gravatar + forge fallback via forgeAvatarFor), confirm.tsx (promise confirmDialog), profilePrompt.tsx, StatusBar (Fetched hint + AI chip)
shared/                       ← useShortcuts, useKeepSelection (WebKit selection restore), highlight.ts (hljs block-comment state G35), utils (timeAgo, modKey…)
features/
├── repository/               ← store (repo/status/branches/tags/stashes/remotes/submodules/statusVersion/conflicts/recents/profileId), WelcomePage (Projects + recents, combined search ↑/↓/⏎, add/remove directory, per-repo logo), RepositoryPage (layout, watcher subscription, RepoLoadingOverlay), CloneDialog, RepoDialogs (create branch/tag/stash with StashPreset, rename, cherry-pick with CherryPickPreset + recordOrigin)
├── home/                     ← projectsStore (Zustand: directories, per-repo logos, scan discoveries; coalesced startup load; normalizeRepoPath/uniqueRepoPaths dedupe), LogoPickerDialog (From file… / From repository… → image_data_url → set logo), HomeStatsStrip (At a glance: most opened / most terminal sessions / most commits from the stats cache / most recent, each links to /stats)
├── graph/                    ← keyboard flow (↑/↓/Home/End move commit, → focus inspector, ← back; focusRequests transient), store (revealCommit, pagination, filters {branch}, find {text, author, matches, truncated} via historySearch, SEARCH_MATCH_CAP 1000), CommitGraph (virtualized, 300ms debounce, n of m pill, animate-locate, fixed REF_COL_WIDTH, gutter + tails, laneWidthFor ≤190), GraphRow (SVG lanes; ref chips: groupRefs, stash Archive node, fitGroups + HoverCard +n, checked-out branch solid success + tick, separated remote → reset dialog, push branch), WipRow
├── commit/                   ← WorkingCopyPanel + draftStore (per-repo drafts persisted); multi-select (shift/⌘, bulk menu), commit box (splitCommitMessage, 50/72 counter, resizable via ui.commitBoxHeight 72–600px, amend), virtualized lists, stage/unstage/discard(+all) on both sides, AI review (workStore per-repo, .gitmoire/review.md), CONFLICTS section (filtered out of unstaged); AtomicCommitsDialog + WorkingCopyPanel atomic flow (workdirUnits → aiCapabilities.planAtomicCommits with settings aiStyle.atomic → editable plan → ipc.commitBatch; ⌘⇧A, palette "Atomic commits"); EditCommitMessageDialog (in-place message edit: HEAD → amend_message, older → reword via rebase_interactive; shared editMessageBlocker disable policy; opened from the inspector double-click/pencil or the graph right-click)
├── diff/                     ← DiffPanel (header toggles, minimap, prev/next change/file via p/n + [/], auto-jump to first change G30, History button → FileHistoryPanel; live reload via statusVersion), DiffViewer (wrap vs virtualized no-wrap), VirtualDiff, DiffMinimap, diffShared
├── conflicts/ConflictResolver← full-window solid surface, header danger tile + progress bar + "n of m", A/B panes (2px top edge, #n chip), line numbers (lineStart + outputStarts), color discipline (picked /10, Result bar), pick controls (middle-line checkbox tri-state, plus→check, header checkbox), explanation overlay, nav "Conflict n of m" in Result header, unresolved dim preview, per-block seamless inline editor (gutter + borderless textarea, live write-through), whole-file edit, virtualized >1500 lines
├── forge/                    ← store.ts (per-repo session cache keyed repoPath|remoteUrl, 60s freshness, inFlight dedup, pickForgeRemote upstream→origin→first), CreatePrDialog (source HEAD, base Select via defaultBranch, title from branch, AI generate via rebaseCommits, reviewer multi-select, draft checkbox, upstream guard)
├── review/                   ← agent review: diff loaders (working/branch/PR), draft store (disk persistence, run log, outdated head checks, batched posting), ReviewStartDialog (agent + preset + saved drafts), ReviewWorkspace (inline anchored drafts, list panel, edit/discard, progress + cancel, local-only mode)
├── worktrees/CreateWorktreeDialog ← tabs New/Existing branch, Folder via suggestWorktreePath (settings.worktreeRoot else parent), Browse parent, Open in new tab
├── sidebar/Sidebar.tsx       ← accordion (flex-col, Section controlled via ui.sidebarSections, Collapse all + sidebarCollapseEpoch, spacerAfter pinning), WORKTREES section (SidebarEmpty, two-line rows, HeadMark tick, switch/reveal/remove/forget, FolderTree marker for held branches), PULL REQUESTS section (count badge, refresh/create, connect hint, checkout via checkoutSpec), branch folder tree (buildBranchTree, checked-out bg-primary/10 + 3px bar, HeadMark gutter, context menu, drag-and-drop G43), remotes as folder rows (Cloud icon, remote menu via remoteWebUrl, REMOTES "+" header action + "Add remote" empty-state → remote_add then fetch), row-menu invariant (hover "…" + right-click same menu)
├── blame/BlameView.tsx       ← blame pane of FileHistoryPanel: virtualized 22px rows, w-72 gutter only on hunk first line (Avatar + author + hash button), hover tint, right-click Open/Blame at/Blame before/Copy hash; fetch skipped when rev == resolved rev; entry via ui.openBlame (pendingRev)
├── history/FileHistoryPanel  ← DIFF/BLAME toggle, WORKING COPY row pinned, virtualized commit list (role=button, double-click/hover/button/right-click → revealCommit), openCommitOid
├── history/undoStore.ts      ← undo/redo tracked() before/after HEAD snapshots; kinds commit/checkout/merge/cherryPick/rebase/reset/revert/branchCreate/Delete/Rename; hard-reset kinds gate on trackedTreeIsClean (untracked files don't block, tracked edits still do)
├── inspector/                ← file filter (hidden behind Search toggle, transient ui.fileFilterOpen, focus seq, FileFilterInput over filterFiles), stash view (stashFiles, single + multi restore with Checkbox + Apply), every commit file row right-click (Apply/Edit/History/Open/Show/Copy path + absolute), Inspector header (Back to working copy, list/tree toggles), FileTreeFoldButton per list, CommitDetails (clamped body, meta card, ref badges, Explain with AI via workStore)
├── terminal/TerminalPanel    ← xterm.js ↔ PTY, theme from design tokens at runtime, per-repo persistent Map sessions (detaches on unmount, kill via killTerminalSession)
├── settings/                 ← store (theme/accent/zoom/reduceMotion, logoAccentLock global default true + logoAccentLockOverrides per-repo map, logoAccent.ts canvas logo-accent extraction, ai + aiProfiles per provider G22, aiStatus, aiStyle commit style + branch prefix rules, profiles IdentityProfile), profiles.ts (applyProfileToRepo repo-local, ensureRepoProfile), SettingCard/SettingRow/SettingEmpty primitives, SettingsDialog (Appearance/Git/Authentication/AI/Shortcuts; SshCard + CredentialHelperCard; EditorCard via preferredEditor; Identity scope footnote; Profiles cards + Linked accounts; AccountsTab: Add account form, rows username@host + default Badge + AccountStatus + Reconnect + "…" menu, auto re-check), Authentication tab = accounts (https) + SSH (git@)
├── stats/                    ← STATS PAGE (route /stats, tab after Home and Agents in RepoTabs, palette "Open stats"): store (tab global|repo, preset, excludeMerges, cache-first loadRepo/loadGlobal, cancelIndexing), StatsPage (Global = me across recent repos + agent usage, Repo = open repository; range select, merge toggle, export menu, stats-progress listener; repo logo ghosted behind repo stats via useProjects), ShareCardDialog + exportActions/exportFiles (JSON, CSV, stylized PNG share card in 3 layouts — landscape 1200×630 / square 1080×1080 / portrait 1080×1350, ≤5 items per section, gitmoire mark + gitmoire.dev footer, repo-logo ghost background; saved via native saveFileDialog + write_file_bytes, anchor download fallback in demo), SectionCard collapsible + every list capped at 10 items via ShowMore/useSectionLimit, RepoStatsView + Heatmap/DistributionBars/ContributorsTable/HotspotsTable/MakeupPanel/HistoryTimeline, UserStatsView + AliasesEditor (settings.statsAliases), AgentUsageView, agentRuns.ts (recordAgentRunStart/End, the API DMS-584 calls); pure helpers + types in packages/core/src/stats; demo data in core/demoStats.ts
├── ai/client.ts              ← binds settings + Rust transports to @darkmagicstudios/core providers (cli = Claude Code/Codex/Gemini/OpenCode/Antigravity + OpenAI/Anthropic/Gemini/Ollama/LM Studio); capabilities: commit msg, explain diff/conflict, PR desc, summarize, review
└── ui/store.ts               ← layout state (sidebar/terminal/palette/dialogs/centerDiff/diff prefs) — view prefs persisted; openCenterDiff folds sidebar via transient sidebarHiddenForDiff, toggleSidebar always closes diff + shows sidebar; sidebarVisible selector
```

**Accent resolution (`--primary`):** logo accent > custom accent > preset accent > brand default,
where the logo accent needs an active repo with a DMS-009 `data:image/` logo, its **effective
lock** on, and a successful extraction. The logo accent is **per-repo**, **locked by default**
(`logoAccentLock`, with a per-repo `logoAccentLockOverrides` escape hatch), **accent-only**
(surfaces/syntax/semantic colors untouched), and `--primary-foreground` is chosen WCAG-safe. All
`--primary` writes route through the resolver (`applyEffectiveAccent()`), which re-applies on repo
switch before the async decode so a previous repo's accent never bleeds.

### Orchestration (`src/features/orchestra/`)

`engine.ts` turns bus messages into agent tabs (`start`), battleplan approvals (`plan`) and status chips/toasts (`done`/`waiting`/`blocked`); `prompts.ts` holds the pure brief builders and plan parsing; `useOrchestraBus` (mounted in `App.tsx`) listens to `orchestra-message` then drains the backlog. Dialogs: `OrchestratorDialog` (task in, spawns the orchestrator agent) and `BattleplanDialog` (approve/skip/send back, then one worktree + agent per task). Agents get `GITMOIRE_AGENT/RUN/REPO` env through `term_create`'s `env` arg (only `GITMOIRE_*` keys are accepted). Tabs carry `callsign`/`runId`. Roles (`roles.ts`): orchestrator / planner / developer (worker) / reviewer / fixer each pick a provider + model (`orchestraRoles` in settings, overridable per run in `OrchestratorDialog` via the shared `RolePicker`; runs keep their own copy, and an unset orchestrator falls back to the planner role). The orchestrator owns the session: it can delegate the battleplan to a planner, and after the reviewer reports it spawns fixers (`--role fixer --worktree <branch>`) that join the worker's existing worktree to close the review loop. Model reaches the CLI through a per-CLI flag (`modelArgs`: claude/codex/cursor/antigravity `--model`, gemini `-m`; OpenCode `--model` only for `provider/model` ids on 1.x, none on 2.x whose TUI has no flag; models foreign to the CLI are dropped). `gitmoire agent start --role <r> [--agent --model]` resolves through the run's roles. Model lists come from the CLIs themselves via `ai_cli_models` (opencode `models`, antigravity `models`, cursor `--list-models`, codex `debug models`; claude uses a static list; gemini has no listing so it is free text), cached in `cliModels.ts`.

### Voice & Copy

Dark Magic Studios voice lives in `src/shared/copy.ts` (taglines, empty states, busy and done messages, `failToast`). Flavour titles, empty states, loading and success toasts; keep git terms (Agents, Stashes, Tags, Remotes, Worktrees, Inspector) and any command with a shortcut literal. `src/shared/easterEggs.ts` holds the witching-hour and thirteenth-commit toasts. No Konami code.

### Demo Mode (why UI testable without Rust)

`ipc.ts` detects Tauri (`__TAURI_INTERNALS__`). Outside it, every command answers from `demo.ts` — deterministic synthetic history, status, diffs, conflict sample. `pnpm dev` in browser and Playwright run entirely on this. **Never** import `@tauri-apps/*` outside `ipc.ts` (dynamic imports inside only).

### State Conventions

- One Zustand store per feature; cross-feature via `useX.getState()` in handlers, hooks in components. No cross-store top-level imports that cycle.
- Persisted: `settings` (whole) and `ui` (partialize: view prefs only). Never persist transient (selections, dialogs, centerDiff).
- Mutating git ops that should be undoable MUST go through `useUndo.getState().tracked({ path, kind, label, extra, action, shouldRecord })`.

## Code Style: NO Inline Comments

Source files contain **no comments** — not doc-comments, not explainers. Express intent via naming/structure; put explanations in `PRODUCT.md`/`DECISIONS.md`/`MEMORY.md`/`AGENTS.md` and `docs/`. Allowed: `eslint-disable`, `@ts-expect-error`, `/// <reference>`, Rust `#[allow]`.

## Design System Rules

> **Direction change (2026-09-24):** the target language is the retro/terminal, keyboard-first **TTY spec** in `packages/design-system/SPEC.md` (audit and backlog in `docs/audit/2026-09-24-tty-audit.md`). Where it conflicts with the rules below, the spec wins for new work.

- **Colors only via tokens** (`bg-surface`, `text-muted`, `text-danger`…) — hex in components is blocker. Tokens: `packages/design-system/src/tokens.css`.
- 8px spacing; `rounded-md` controls, `rounded-lg` surfaces.
- Motion 150–250ms `cubic-bezier(0.16,1,0.3,1)`; centered dialogs animate with centering translate — `animate-dialog-in` (G7).
- Graph lane colors: `--graph-0…9`. Diff backgrounds: `bg-diff-add/15`, `bg-diff-del/15`.
- Every icon button gets `Hint` tooltip; destructive menu items use `destructive` prop. Exception: icon button inside row with `Hint` loses its own — Radix would open two.
- **User strings (paths, branch names, URLs) need wrap/truncate**: dialog copy wraps via primitives (G32), menu labels `max-w-64 truncate`, toasts `overflow-wrap: anywhere`. File rows: name `max-w-full shrink-0 truncate`, dir `min-w-0 flex-1 truncate` — name wins.
- Sentence case for all UI text.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
