# DECISIONS.md — gitmoire Architecture Decisions & Hard-Won Gotchas

> Architecture decisions and gotchas for the gitmoire desktop app.

## Design Principles

- **One full refresh per repository open.** Cached opens show the snapshot
  immediately and refresh in the background; cold opens await the same refresh
  before clearing the loading state.
- **Status and LFS share the working-copy scan when requested together.**
  `repo_working_status` derives LFS paths from the same status file list used by
  the working-copy panel. A failed LFS probe returns a null snapshot without
  discarding the Git status.

- **25 features done well** — minimal, GitKraken-inspired but not clone. Never copy assets/layouts.
- **Repo-local identity only** — never touch global gitconfig (G6). Profiles stored per-repo.
- **No OAuth device-flow** — deliberate removal (G18): GitHub-only, fork-breaking, expires in 2h for GitLab/Bitbucket, Atlassian has no device grant.
- **No telemetry / no cloud** — MIT, local only.
- **Commit signing is config-driven, zero UI** — reads git config, never reimplements (G33).

---

## Hard-Won Gotchas (do not re-learn these) — G1–G49

- **G1 — libgit2 pathspecs are fnmatch**: `"*"` matches everything, `"."` matches NOTHING
  (unlike git CLI). Caused the unstage-all bug.
- **G2 — HTML5 drag-and-drop needs `"dragDropEnabled": false`** on the window in
  tauri.conf.json, or Tauri's native file-drop handler swallows all drag events.
- **G3 — `window.confirm` is unreliable in the Tauri webview** — always use
  `confirmDialog()` from `@/components/confirm`.
- **G4 — tokens.css must be imported by RELATIVE path** in globals.css (postcss can't
  resolve the package alias).
- **G5 — Tauri command args are camelCase** end-to-end; crate has `allow(non_snake_case)`.
- **G6 — GitKraken (and others) rewrite the GLOBAL gitconfig** when switching profiles.
  gitmoire identity profiles therefore write **repo-local config only** — never change this.
- **G7 — dialog animation**: animating `transform` overrides the `-translate-x/y-1/2`
  centering → visible jump. `dialog-in` keyframes include `translate(-50%,-50%)`.
- **G8 — stage/unstage hunk indices** refer to the compact (3-context-line) diff; per-hunk
  actions are hidden in whole-file view on purpose.
- **G9 — graph store `lastPath` guard**: switching repos resets commits/filters/selection
  atomically; CommitGraph is keyed by repo.path to reset input drafts. Prevents one repo's
  history showing under another's header. Same class of bug hit the commit box (drafts
  leaked across repos) and the AI explanations (stuck to the previous commit/conflict):
  any state that is conceptually per-<something> must not outlive that something —
  commit drafts + amend live in `features/commit/draftStore.ts` keyed by repo.path
  (drafts persisted, amend transient single-active); ConflictResolver is keyed by
  file so its aiText dies with the selection. AI review and commit-explain results
  moved the other way BY DESIGN (owner request): they live in
  `features/ai/workStore.ts` keyed by repo path / repo+oid, so navigating away does
  NOT kill them — the keying is what prevents cross-contamination, not the
  component lifetime.
- **G10 — discard cannot touch submodules** from the parent repo; engine returns leftover
  paths and the UI names submodules explicitly.
- **G11 — wrap mode in diffs is NOT virtualized** (variable heights); the default no-wrap
  path is. Keep large-file work on the no-wrap path. Guards for huge files (e.g. giant
  SQL data files): diffs over 3000 lines force the virtualized path and disable the wrap
  toggle (`wrapUnavailable` in diffShared); `highlightLine` skips hljs above 5000 chars
  and LRU-caches results; `wordDiff` degrades to whole-line equal segments past
  `WORD_DIFF_MAX_CELLS` (500k LCS cells) — its O(m×n) table on two long INSERT lines
  would otherwise allocate 100MB+ and freeze scrolling.
- **G12 — first icon build**: `pnpm icons` then `pnpm --filter @darkmagicstudios/desktop exec
  tauri icon src-tauri/icons/icon.png` (release workflow does this).
- **G13 — files without a trailing newline**: libgit2 diffs contain `\ No newline at end
  of file` marker lines (origins `<`, `>`, `=`) whose content lacks its own `\n`. Any
  hand-built patch text must re-emit those markers (and terminate the unterminated line
  first) or `git apply` fails with "invalid patch instruction". `single_line_patch`
  restores markers from content; staging an addition below the old unterminated last
  line auto-drags in that line's newline-fix pair (like `git add -p`); `pair_partner`
  must NOT treat markers as block boundaries; `file_diff` filters marker rows out of
  UI lines. Regression tests: `*_handle_missing_trailing_newline`.
- **G16 — GUI apps on macOS don't inherit the shell PATH**, so `which claude` from the
  webview/Rust would miss CLIs installed via npm/homebrew/nvm when the app is launched
  from Finder. `ai_cli.rs::search_path` augments PATH with well-known install dirs
  (~/.local/bin, ~/.npm-global/bin, /opt/homebrew/bin, ~/.nvm/versions/node/*/bin,
  ~/.opencode/bin, pnpm homes, mise shims, …) and falls back to a
  `$SHELL -lc 'command -v …'` login-shell lookup — but note `-lc` is login
  NON-interactive: zsh reads .zprofile, NOT .zshrc, so a CLI whose installer only
  adds PATH to .zshrc (OpenCode's curl installer does exactly this, installing to
  ~/.opencode/bin) is invisible to BOTH nets unless its dir is in the well-known
  list. When a "CLI not detected" report arrives, ask HOW it was installed and add
  the installer's dir; don't switch the fallback to `-lic` (interactive rcs can be
  slow/noisy and would break under the timeout); `run()` reuses the
  augmented PATH (npm shims need `node` resolvable) and prepends the binary's own dir.
  Also: killing a timed-out CLI can leave a grandchild holding the stdout pipe — never
  join the reader threads on the timeout path or the kill blocks until the grandchild
  exits. And the `{OUTPUT_FILE}` placeholder must be substituted only when an argument
  IS the placeholder (exact match, never `contains`) — prompts passed as args can
  legitimately contain the literal text, e.g. a staged diff of ai_cli.rs/cliAgents.ts
  themselves (regression test: `leaves_prompt_args_containing_placeholder_text_untouched`).

- **G17 — hosting credentials in the API-token era**: Bitbucket Cloud removed app
  passwords 2026-07-28; the replacement is an Atlassian **API token with scopes**
  (`read:repository:bitbucket` + `write:repository:bitbucket` — write does NOT imply
  read). The identity differs per surface: **git over HTTPS wants the Bitbucket
  username** (case-sensitive) or the static `x-bitbucket-api-token-auth`, while the
  **REST API wants the Atlassian account email**. AccountsTab therefore asks for the
  email, verifies via Basic auth against `api.bitbucket.org/2.0/user`, and stores the
  `username` the API returns — never the email, which fails for git. Related traps:
  API tokens **expire** (app passwords never did), so accounts silently rot and
  nothing warns yet; `accounts::add` keys by host alone and `retain`s away any
  existing row, so adding a second account for the same host **deletes** the first
  (blocks work+personal on one host); the account is only offered on libgit2 attempt
  0, so a wrong username falls through to the credential helper and the account
  silently stops participating. Finally, HTTP **402 is not auth** — a free Bitbucket
  workspace over its 5-user limit turns private repos read-only while public repos
  still accept pushes, and the user count includes per-repo and group grants, not
  just the members list.

- **G18 — the two supported credential methods are SSH keys and access tokens**;
  OAuth sign-in was built (GitHub device flow) and then **deliberately removed** —
  it only ever helps github.com, ties the client id to the maintainer's personal
  OAuth app registration (forks cannot use it, deleting it breaks every user), and
  leaves Bitbucket/self-hosted second-class. Do not re-add it without a reason that
  survives those three points. Consequences to keep in mind: GitLab and Bitbucket
  OAuth tokens expire in **2 hours** with refresh tokens (GitHub's do not), so any
  future OAuth work needs refresh support in the credential callback FIRST — a bare
  access token there is worse than a PAT. Atlassian has no device grant at all.
- **G19 — credential preferences reach the engine through a process-global**, not
  through command arguments: `make_callbacks()` takes no parameters, so `App.tsx`
  pushes `{sshKeyPath, sshUseAgent, useCredentialHelper}` via
  `ipc.setCredentialPrefs` → `commands::credential_prefs_set` →
  `remote::set_credential_prefs` (an `OnceLock<RwLock<CredentialPrefs>>`), mirroring
  `accounts::CONFIG_DIR`. Any new credential setting goes in that struct. The SSH
  branch is **attempt-aware**: attempt 0 tries the agent (when enabled), later
  attempts walk `ssh_key_candidates()` one key per retry — without that, a
  present-but-useless agent credential is re-offered forever and the configured key
  is never reached; the candidate index shifts by one when the agent is disabled.
  `Cred::ssh_key` passes `None` for the passphrase, so **passphrase-protected keys
  only work via the agent**. `ssh_key_generate` shells out to `ssh-keygen -t ed25519
  -N ""` and REFUSES to overwrite an existing file — never relax that.
- **G22 — AI settings are per provider**: `ai` holds the ACTIVE config, `aiProfiles`
  keeps one `AiProfile` (model/baseUrl/apiKey/cliAgent/cliPath) per `AiProviderKind`.
  `setAi` write-through-caches into the active provider's profile; `setAiProvider`
  saves the outgoing profile and restores the incoming one (preset defaults on first
  use). Never reset model/baseUrl inline in the UI on provider change — that was the
  original bug, and it also carried one provider's API key over to the next. Old
  persisted settings with no `aiProfiles` are seeded from `ai` in `onRehydrateStorage`.
- **G21 — do NOT conclude an SSH algorithm is unsupported from the absence of a
  build define.** `libssh2-sys` never sets `LIBSSH2_ED25519`, but it does not need
  to: `crypto.c` includes `openssl.c`, and `openssl.h` derives the define from the
  OpenSSL version (`>= 1.1.1` → 1). With `vendored-openssl` (3.6.x) **ed25519 and
  ECDSA are fully supported** — verified with `nm` on
  `target/*/build/libssh2-sys-*/out/build/libssh2.a` (23 ed25519 symbols) and by an
  end-to-end probe. An earlier release briefly shipped an "SSH keys must be RSA"
  gate based on this wrong inference; it was removed. To diagnose SSH auth for real,
  add a temporary `#[ignore]`d test in `remote.rs` that calls
  `remote.connect_auth(Direction::Fetch, Some(make_callbacks()), None)` against a
  real host (fast — authenticates without fetching objects) and vary key/URL via env
  vars. Remember the final `Err` in `make_callbacks` MASKS libgit2's own message, so
  never diagnose from the toast alone.
- **G23 — libssh2 does NOT read `~/.ssh/config`**: `Host` aliases, `IdentityFile`,
  `Port`, `ProxyCommand` — none of it applies inside gitmoire, only in the user's
  terminal. Verified: with `~/.ssh/config` mapping github.com to a working key and
  the agent off, auth FAILED; with the agent on holding the same key it succeeded.
  So the SSH agent is the multi-key/per-host path. Without the agent,
  `ssh_key_candidates` offers the configured key, the two defaults, then any other
  keypair discovered in `~/.ssh` (a file with a matching `.pub`), capped at
  `MAX_SSH_KEYS` = 5 because servers refuse after a handful of failed attempts.
- **G24 — never resolve a branch name with `resolve_reference_from_short_name`
  alone**: libgit2's dwim follows gitrevisions precedence, where **tags shadow
  branches** (`refs/tags/x` before `refs/heads/x`). Real repos routinely carry
  deployment tags named `demo`/`production` next to the branches — merge then
  reported "Already up to date" (tag commit was an ancestor) and the graph's
  branch filter showed the tag's stale history, i.e. "merge doesn't work but
  GitKraken is fine". `branch::resolve_branch_ref` tries `refs/heads/<name>`,
  then `refs/remotes/<name>`, then falls back to dwim (kept so filtering by tag
  still works) — use it for every branch-name lookup (merge, rebase, history
  filter use it today). Related: the fast-forward merge path must use SAFE
  checkout (checkout_tree before set_target) — it originally force-checked-out
  and silently destroyed uncommitted changes. Regression tests:
  `*_prefers_branch_over_same_named_tag`, `merge_fast_forward_preserves_uncommitted_changes`.
- **G25 — explicit merges are no-ff; only pull fast-forwards by default**: in
  merge-flow teams (feature→staging→demo→production) the target often already
  contains the source, so git's default fast-forward moves the pointer and
  leaves NO merge commit — users read the empty graph as "merge didn't work"
  (verified via a user repo's reflog: `fast-forward merge production` followed
  by their manual reset + a GitKraken no-ff redo). `branch::merge` takes
  `no_ff`; drag-merge and both "Merge into current" menus pass `true`, the drop
  dialog's "Fast-forward if possible" and `remote.rs` pull paths pass `false`.
  Issue #20 (2026-09-12, a fork owner wanting GitHub's "Sync fork" result) asked
  for GitKraken's second option, so both menus ALSO carry "Fast-forward current
  to this" (sidebar) / "Fast-forward current branch to this" (graph chip): it
  passes `no_ff = false` and is DISABLED unless `merge_can_ff(HEAD, source)` is
  true — the menu effect asks the engine on open (branchMenuFf / refMenuFf,
  null while loading, `cancelled` flag against a stale answer) and the item is
  never hidden. Demo mode answers from commit indices (demoCanFastForward:
  source newer than target), so with `main` at the tip every demo entry is
  disabled and the e2e asserts that state; the engine tests cover the true
  case. The no-ff default itself is unchanged.
  Regression test: `merge_no_ff_creates_merge_commit_when_fast_forward_possible`.
- **G20 — accounts are HTTPS-only; SSH remotes never consult them**:
  `accounts::host_of_url` parses only `://` URLs (scp-style `git@host:path` returns
  `None`) and the lookup lives inside the `USER_PASS_PLAINTEXT` branch, which the
  SSH transport does not offer. A user who adds a verified account and then pushes
  an SSH remote gets `class=Ssh; code=Auth` and no hint that the account was never
  involved. Keep the Accounts and SSH cards clearly separated in copy.
- **G28 — a paused libgit2 rebase never concludes by committing**: when
  `branch::rebase` pauses on conflicts, resolving the files and committing by
  hand leaves `.git/rebase-merge` behind, so `repo.state()` reports "rebase"
  forever (the original bug: rebase → resolve → merge → red badge stuck).
  `commit()` cleans up MERGE state but not rebase. The toolbar state badge
  (Toolbar.tsx `StateActions`) is therefore an ACTION menu: continue rebase
  (rebase_continue), abort rebase (rewinds — destructive confirm), abort
  merge, and "clear state, keep everything as is" (`repo::cleanup_state` →
  libgit2 `git_repository_state_cleanup`, which removes state markers without
  touching HEAD/worktree). Never auto-clear state; a paused rebase may be
  genuinely in progress. Regression test:
  `cleanup_state_clears_a_stale_rebase_without_touching_files`.
- **G26 — every store action that awaits MUST re-validate before set()**: a slow
  response resolving after a repo switch/newer request used to overwrite fresh state —
  a stale `refresh()` flipped the whole app back to the previous repo, `loadMore`
  appended repo A's page under repo B, older filter results replaced newer ones, and
  an in-flight watcher handler (closure over `repoPath`) reloaded the old repo's graph
  after `unlisten()`. The convention now: capture a module-level sequence token
  (`++seq`) before the await and bail if it moved or `get().repo?.path !== path`
  after; repository/store.ts (openSeq/fullSeq/statusSeq — statusSeq is shared between
  refresh and refreshStatus so an older full refresh can't clobber a newer status),
  graph/store.ts (requestSeq + `get().layout !== layout` before mutating the shared
  GraphLayout), DiffPanel (requestSeq ref), and RepositoryPage's watcher handler
  (`stillCurrent()` after every await + trailing `pending` re-run instead of dropping
  events mid-refresh) all follow it. Apply the same pattern to any new async store
  action. Related: the `void listen(...).then((fn) => unlisten = fn)` pattern leaks
  the subscription if cleanup runs first — always `if (cancelled) fn(); else unlisten = fn`.
- **G27 — conflict markers are exactly 7 chars; the parser must be lossless**:
  `startsWith('=======')` once consumed legitimate content (setext/RST underlines,
  `========` dividers) as the separator and silently deleted it on resolve. parse.ts
  now matches `/^={7}\r?$/` etc. (7 chars + space-or-EOL), stores the RAW marker
  lines on each block (`markers.open/base/separator/close`), and serializes
  unresolved blocks from those raw lines — preserving diff3 base labels, CRLF, and
  bare markers byte-for-byte. A close marker without a separator is malformed and
  falls back to plain text. Never rebuild marker lines from labels.
- **G30 — the diff auto-jump must be pre-paint AND virtualizer-reset-proof**:
  the "open at first change" jump looked fine in code twice and was broken both
  times in the running app; the failure chain (found by frame-tracing scrollTop
  via Playwright, not by reading code): (1) `setDiff` (.then) and
  `setLoading(false)` (.finally) resolve in DIFFERENT microtasks → separate
  commits, so an effect gated only on `diff` fires while the scroller still
  shows the loading spinner (scrollHeight = clientHeight, jump silently
  no-ops) — gate on `!loading` too; (2) the jump must be a `useLayoutEffect` +
  instant `behavior: 'auto'`, or the user watches the top of the file paint
  first and then travel (the original useEffect+rAF+smooth version); (3)
  tanstack `useVirtualizer._willUpdate` calls `_scrollToOffset(cached ?? 0)`
  whenever its scroll element (re)attaches — under StrictMode double-effects
  in dev this re-attach runs right after the parent's jump and silently
  resets scrollTop to 0, so the jump re-asserts once on the next
  animation frame (no-op in production builds). Regression e2e:
  `clicking a file opens the diff already at its first change` — it traces
  scrollTop every frame from before the click and fails on ANY intermediate
  value, so it catches both smooth-scroll regressions and lost jumps; the
  demo repo's `src/data/palette-seed.sql` (change ~480 rows deep) exists for
  this test.
- **G29 — profiles are REPO-BOUND, never a global mode switch**: a profile
  (identity + per-host account picks) is assigned to a repo once and stored in
  that repo's local config (`gitmoire.profile` = id, `gitmoire.accounts` =
  `host=username,...`) — deliberately NOT GitKraken's global active-profile
  model (G6), so "forgot to switch profiles" cannot happen. The credential
  callback has no repo context (G19: `make_callbacks()` takes no params), so
  each remote op (fetch/push/push_tag; clone clears) calls
  `prime_account_bindings(&repo)` which parses `gitmoire.accounts` into a
  **thread_local** — safe because libgit2 invokes the credentials callback on
  the same spawn_blocking thread as the operation; a process-global here would
  race concurrent ops on different repos. Related invariants: accounts are
  keyed (host, username) with keyring entries `acct:<host>:<username>` — the
  legacy bare-host entry migrates on first read ONLY when a single account owns
  that host (ambiguous = skip, never guess a token's owner); every host keeps
  exactly ONE `isDefault` (ensure_defaults runs on every load/save);
  `ensureRepoProfile` runs before commit and push — assigned repo → no-op,
  exactly one profile → silent stamp (existing single-profile users never see
  the dialog), two+ → ask once, cancel → proceed unassigned without blocking
  the action. The SILENT stamp never clobbers a manual identity: if the repo's
  effective user.email differs from the global one (a deliberate repo-local
  override set outside gitmoire), applyProfileToRepo runs with
  preserveIdentity and writes only the profile id + account bindings. account_check flips `verified` on 401 ONLY — network errors and
  odd statuses never mark an account broken (offline must not rot accounts);
  Bitbucket re-checks need the stored Atlassian `email` (G17) and are skipped
  without it.

- **G31 — on Windows every `Command` needs `CREATE_NO_WINDOW`**: gitmoire is a
  GUI-subsystem process with no console, so spawning a console-subsystem child
  (`git.exe`, `ssh-keygen`, an AI CLI) makes Windows allocate one — and on
  Win11 22H2+ that opens the *default terminal application*, i.e. a real
  Windows Terminal/PowerShell window that flashes on screen and **steals
  keyboard focus** (issue #1). The reported "PowerShell window every ~20
  seconds" was a feedback loop, not a timer: auto-fetch's `window.focus`
  handler (RepositoryPage, 30s throttle) fetches → the credential chain falls
  through accounts/SSH to `credentials_from_git_cli`'s `git credential fill`
  → the console flash steals focus → the user clicks back into the app →
  focus event → another fetch ~30s later. So a flashing child process is
  self-sustaining; fixing the flash fixes the frequency. All spawns therefore
  go through `proc::hidden()`. Notes: `git2`'s own `Cred::credential_helper`
  already sets the flag (verified in git2-0.20.4 `src/cred.rs`), so step 4 of
  the credential chain was never the culprit; `portable_pty`'s ConPTY child is
  also fine. The guard is a source-scan module test in `proc.rs`
  (`every_spawn_goes_through_hidden`) because the real symptom is invisible on
  macOS/Linux CI — it was verified to fail by temporarily adding a bare
  `Command::new` elsewhere. Cross-compiling to check the `cfg(windows)` arm
  isn't possible locally (no Windows target/SDK); CI's windows clippy job is
  the gate.

- **G39 — a Radix `asChild` trigger needs a child that FORWARDS ITS REF**: the graph's
  `+n` HoverCard opened but its content sat at `transform: translate(0, -200%)` — the
  popper's "not positioned yet" parking spot — because `Badge` was a plain function
  component, so Slot could not attach the anchor ref and floating-ui never measured
  the trigger. Playwright reported the chips as "outside of the viewport" while
  `toBeVisible` passed. `Badge` is `forwardRef` now; any design-system primitive used
  as an `asChild` trigger (Tooltip, DropdownMenu, HoverCard) must be too. Debugging tip:
  read the popper wrapper's inline style — `translate(0, -200%)` means "no anchor".
- **G38 — confirmDialog labels are user-controlled strings too**: confirm.tsx's
  footer is `flex-wrap` and the confirm Button is `min-w-0 max-w-full` with a
  truncating span, so a long confirmLabel can never spill past the dialog edge —
  but the real fix is upstream: keep confirmLabel a short verb phrase and put
  branch/file names in `path` or the description. E2E `double-clicking a
  separated origin chip…` measures the button's right edge against the dialog.
- **G32 — `break-words` is NOT enough inside a flex container; use
  `overflow-wrap: anywhere`**: a file path has no spaces, so it is one
  unbreakable word and bleeds straight out of a fixed-width dialog (issue #2,
  the "Discard changes?" popup). The subtlety that cost a second round: CSS
  `overflow-wrap: break-word` breaks a long word visually but **does not
  reduce the element's min-content width**, while `anywhere` does. Dialog
  descriptions are plain blocks, so `break-words` fixed them — but
  `DialogTitle` in `confirm.tsx` is `flex items-center gap-2` (it holds the
  warning icon), and its bare text node becomes an anonymous flex item whose
  `min-width: auto` resolves to min-content, so `break-words` left
  `Delete "<long path>"?` overflowing by 225px. Both primitives therefore use
  `[overflow-wrap:anywhere]`. Sonner already sets that property on the toast
  container and it inherits, so toasts were never affected. Dropdown menus
  clip instead (`overflow-hidden`) and their path labels already truncate
  (`max-w-64 truncate`), so they widen rather than bleed. Regression e2e:
  `long paths stay inside confirmation dialogs` — it measures every `h2`/`p`
  in the dialog for both `scrollWidth - clientWidth` and spill past the
  dialog's right edge, covering the title and the description, and it was
  verified to fail with either primitive's class removed. The demo repo
  carries a deeply nested untracked file for it.

- **G33 — libgit2 never signs, and empty-string git config must read as unset**:
  git2's `repo.commit()` ignores `commit.gpgSign` completely (it also never reads
  `gpg.format`/`user.signingKey`), so every signable commit goes through
  `sign::create_commit`. Traps found building it: (1) `commit_signed` does NOT
  move any ref — the caller updates HEAD itself, resolving the symbolic target
  first (force-update the branch; unborn HEAD → create the ref; detached →
  `set_head_detached`). Never `repo.reference("HEAD", …)` — that overwrites HEAD
  with a direct ref and detaches the user. (2) Real global gitconfigs carry
  empty-string values (`gpg.format =`, `gpg.ssh.program =`); git CLI itself
  fatals on the empty `gpg.format` during `verify-commit` (integration tests
  isolate with `GIT_CONFIG_GLOBAL=/dev/null`), so `signing_config` filters empty
  strings to defaults instead of erroring. (3) Amend keeps the unsigned path
  byte-identical (`commit.amend`, original committer preserved) and only
  hand-builds the commit when signing is on — the signed amend passes the
  ORIGINAL author and committer to match. (4) A signing failure returns an error
  BEFORE anything moves — index and HEAD stay untouched, matching git CLI's
  block-the-commit behavior; never fall back to committing unsigned.

- **G34 — libgit2 worktrees: the traps that shaped `core/worktree.rs`**: (1) a
  linked worktree's `repo.path()` is `<main>/.git/worktrees/<name>` and its
  `commondir()` is the main `.git` — open the MAIN repo via
  `Repository::open(commondir)` before listing/adding/removing, and never trust
  `repo.path()` to be `<workdir>/.git`. (2) `git_worktree_add` creates the target
  folder with `mkdir EXCL` and does NOT create parents, so the engine pre-creates
  the parent and turns "folder exists" into a plain message. (3) libgit2 does
  NOT stop a checkout of a branch another worktree has checked out (git CLI does);
  `branch::checkout_branch` runs `worktree::checked_out_elsewhere` first, and
  `worktree::add` does the same before touching disk. (4) `Worktree::prune` needs
  `valid(true)` to remove a VALID worktree and `working_tree(true)` to delete
  the folder — without the flag only the `.git/worktrees/<name>` entry goes and
  the folder stays as an orphan; pass `working_tree` only when the folder still
  exists (rmdir on a missing path errors). (5) A missing worktree cannot be
  opened, so its branch is read from `.git/worktrees/<name>/HEAD` by hand. (6)
  The watcher watches the WORKDIR recursively, so a linked worktree never saw
  its own index/HEAD (they live under the main `.git`) — `watcher.rs` now watches
  the extra gitdir roots and filters them with the same metadata rules, and
  `worktrees/*/HEAD|gitdir` under the main `.git` count as relevant so the main
  tab notices a sibling worktree's checkout; `ref_fingerprint` folds worktree
  name/path/HEAD in so that change becomes a FULL refresh (the worktree list is
  loaded by `refresh`, not `refreshStatus`). (7) macOS temp paths differ from
  their canonical form (`/var` vs `/private/var`), so `is_current` compares
  canonicalized paths — tests compare canonicalized `main_path` for the same
  reason. Frontend invariant: a worktree opened in the app is just another repo
  tab (same store, watcher, terminal session, drafts keyed by its own path), and
  `RepositoryInfo.isWorktree/mainPath` is the only thing that tells it apart.
  (8) Other worktrees' uncommitted change counts (`changedFileCount`, DMS-716)
  are point-in-time, not live-watched: `watcher.rs` deliberately ignores sibling
  worktrees' `index` and working folders, so `useRepo.refresh()` loads worktrees
  in two phases (fast `includeDirty: false` with `mergeKnownDirty` preserving
  prior counts, followed by background `includeDirty: true`) and
  `RepositoryPage` runs a throttled `refreshWorktrees()` when the window regains
  focus or visibility.

- **G36 — react-resizable-panels saves ONE layout per SET of panels**: the
  `autoSaveId` layout is keyed by the ids/order of the panels currently
  mounted, so conditionally rendering the Sidebar `<Panel>` (folded away for a
  diff) or the Inspector (file-history focus mode) created two or three
  independent layouts and the inspector "remembered" a different width in each
  (owner report 2026-09-05). RepositoryPage therefore keeps all three panels
  MOUNTED with stable ids (`sidebar`/`center`/`inspector`), marks the outer two
  `collapsible collapsedSize={0}`, and drives them through
  `ImperativePanelHandle.collapse()/expand(default)` from effects on
  `showSidebar` / `focusMode`; only the panel CONTENT and the resize handle
  are conditional (`hidden` class). Collapsing hands the freed space to the
  neighbouring center panel, so the inspector's share never moves. The
  autoSaveId was bumped to `gitmoire-main-v2` so stale per-set layouts are
  ignored. `onCollapse` on the sidebar syncs `ui.setSidebarOpen(false)` when the
  user drags it shut (guarded so the programmatic diff-fold does not flip the
  persisted preference — see the ui store notes on sidebarHiddenForDiff).
  `expand(minSizeOverride)` is used because a panel restored collapsed from
  storage has no remembered pre-collapse size and would otherwise open at
  minSize. TRAP (owner report 2026-09-07, "sidebar off after every new
  install/relaunch"): the library fires `onCollapse` while RESTORING a saved
  layout, so quitting with a diff open (sidebar folded → layout saved at 0)
  made the next launch's restore-collapse run the handler at a moment when
  `sidebarHiddenForDiff` had already reset to false — it wrote
  `sidebarOpen=false` to the persisted store and the sidebar stayed hidden
  until ⌘B. The handler now trusts a collapse ONLY while the sidebar handle is
  being dragged (`sidebarDragging` ref set from `PanelResizeHandle.onDragging`)
  and otherwise re-expands on the next frame when the store wants the sidebar
  visible. Regression e2e: `the sidebar comes back after a relaunch that
  happened with a diff open` (opens a diff, reloads, asserts the sidebar is
  visible AND `gitmoire-ui.state.sidebarOpen` is still true). The mirror
  image (owner report 2026-09-10): dragging the sidebar shut and back open in
  ONE gesture re-expanded the panel while `sidebarOpen` stayed false, so an
  empty column sat where the sidebar belonged until ⌘B — `onExpand` now flips
  `sidebarOpen` back on when the drag caused it. INSPECTOR: `collapsible` is
  `{focusMode}`, not always on — a collapsible panel snaps to 0 once a drag
  crosses half its minSize (library `resizePanel`), and nothing re-expanded
  it inside the same repo. With collapsible off the library clamps the drag
  at `INSPECTOR_MIN_SIZE`; when file history opens the prop flips true and
  the effect collapses it; when it closes, the Panel's own layout effect
  (`reevaluatePanelConstraints`, child-first) resizes it to minSize and
  RepositoryPage's useLayoutEffect then `resize()`s it to the width captured
  before the collapse (`expand()` is a no-op on a non-collapsible panel).
  Regression e2e: `the inspector stops at its minimum width when dragged and
  comes back after file history`, `dragging the sidebar shut and back open
  shows its content again`.
- **G37 — neither libgit2 nor `git stash push -- <paths>` gives a truthful partial
  stash**: libgit2's `git_stash_save_with_opts` + paths resets the WHOLE working
  tree (verified: stashing only `a.txt` reverted the dirty `b.txt`, silent data
  loss) and git2 0.20.4's `StashSaveOptions` has no `message` setter. The git CLI
  was tried next and is wrong differently: with other files STAGED, `git stash
  push -- a.txt` builds the stash tree from the whole index, so the stash shows
  b.txt too and popping it re-applies b.txt (owner report 2026-09-07, reproduced
  with `git diff --name-status stash@{0}^ stash@{0}`). misc.rs::stash_paths
  therefore assembles the three stash trees itself (see the misc.rs entry).
  Regression tests: `stash_selected_files_leaves_the_rest_in_place`,
  `stash_selected_untracked_file_only`,
  `stash_selected_staged_file_leaves_other_staged_files_alone` (also asserts
  `git stash list` sees the hand-built stash and the message reads "On master:
  only a"), `stash_selected_new_staged_file_is_removed_and_restored` (`git stash
  show --name-only` lists exactly that file). Do not move it back to either
  primitive without re-running those.
- **G35 — diff highlighting is PER LINE, so multi-line comments need carried
  state**: hljs is run on each diff line alone (cache-friendly, virtualizer-
  friendly), which rendered the inner lines of a `/** … */` block as code (issue
  seen on a TS enum's JSDoc). hljs 11 dropped the public `continuation`
  parameter, so `highlightLineState(code, lang, startsInComment)` fakes it:
  when a line starts inside a block comment it highlights `opener + code`
  (`/*` or `<!--` per language, BLOCK_COMMENT_OPENERS) and strips the opener's
  escaped text from the first span; whether a line ENDS inside a comment comes
  from the result's `_top` mode chain (walk `parent`s for scope 'comment') and
  the mode's `endRe` must NOT match the empty string — that is what separates
  `/* */` from `//` (whose end is `$`), and it also keeps TS's JSDoc mode
  (`/**` begin) in scope, which an "opener matches beginRe" check missed.
  `diffShared.prepareCommentStates(diff, language)` (called from DiffViewer's
  render, memoised per diff in a WeakMap, capped at 8000 lines) walks each hunk
  with SEPARATE old/new running states (deletions advance old, additions new,
  context both) and stores per-DiffLine flags in a WeakMap that CodeLine and the
  word-diff segment renderer read; state resets at every hunk boundary, so a
  hunk that starts mid-comment still misrenders unless whole-file view is on.
  Languages without a block opener (python, yaml, bash, json, markdown, ruby)
  ignore the flag. FALSE-POSITIVE GUARD (owner found SettingsDialog.tsx greyed
  out from a JSX text node `feature/*` — same symptom in GitKraken): hljs has
  no JSX grammar, so `/*` inside JSX text opens a "comment"; `openerGluedToCode`
  reads the text before the last `hljs-comment` span in hljs's own output and
  refuses to carry the state when that opener is glued to a word char, `/` or
  `>` (real comments follow whitespace/punctuation — `foo(/*`, `; /*` and
  line-start `/*` still carry). The line itself still renders as hljs paints
  it; only the continuation is suppressed. Unit tests: `tests/unit/
  highlight.test.ts` (vitest aliases `@/shared/highlight` and `highlight.js` to
  the desktop package for this).

- **G40 — do not ls-remote before a push to detect "nothing to send"**: two
  traps killed that approach for issue #17. (1) git2 0.20's `Remote::list()`
  builds a slice from the raw pointer libgit2 returns, which is NULL for a
  remote with zero refs (the first push to an empty bare repo) — debug builds
  abort with a `from_raw_parts` precondition panic inside the test, release
  builds run undefined behaviour; git2 0.21 adds the null check but also drops
  the default `ssh`/`https`/`cred` features, so the bump is its own change.
  (2) `RemoteConnection::default_branch()` is no guard: neither libgit2's local
  transport nor git's receive-pack advertises HEAD in the PUSH direction, so it
  returns not-found for every non-empty remote too. `remote::push` therefore
  compares against the remote-tracking ref offline (`tracking_ref_matches`);
  if a real advertisement check is ever wanted, connect with
  `Direction::Fetch` for the listing and only after the git2 bump.

- **G42 — the tab-switch auto fetch must wait for the remotes to load**: the
  RepositoryPage auto-fetch effect keys on `repoPath` and runs `tick()` at once,
  but `useRepo.open()` sets `repo` with `remotes: []` and only then awaits
  `refresh()`, so on a real repo the immediate tick saw zero remotes, returned,
  and nothing fetched until the interval — a 15-minute setting meant a tab switch
  never fetched (issue #20 follow-up, 2026-09-13, reproduced by `gitmo open`-ing
  another tab and back while a remote had moved). Demo mode hides it because the
  demo refresh resolves before React commits. The effect now also depends on
  `autoFetchRemotes` (the remote names joined, a STRING so re-setting the same
  list does not re-run it) and bails while it is empty; when the names arrive the
  effect re-runs and fetches. Playwright cannot see this one — verify against the
  installed app with a remote that moved: `gitmo open <other>` then `gitmo open <repo>`
  and check `.git/FETCH_HEAD`'s mtime. TRAP while doing that: `tick()` also returns
  on `document.hidden`, and WebKit reports the page hidden while the window is
  fully covered (VS Code in front), so a switch driven from a terminal often
  fetches nothing and the 1-minute interval later does — that looked like the fix
  failing twice on 2026-09-13; a temporary localStorage guard log proved every
  skipped tick was `hidden: true` and every visible switch fetched. Bring the
  window to the front (`open -a gitmoire`) before switching.
- **G44 — `BlameHunk::final_signature()` can be NULL after `blame_buffer`**: libgit2
  splits a committed hunk around an uncommitted edit and the split halves keep a
  non-zero `final_commit_id` but NO signature; git2 0.20's `final_signature()`
  dereferences it and raises a NON-UNWINDING panic, so the whole app aborted the
  first time anyone blamed a tracked file with WIP edits (issue #21, one day after
  blame shipped in 0.13.0; the existing test appended a line, which never splits).
  blame.rs reads author/email/time from `repo.find_commit(oid).author()` instead,
  cached per oid next to the summary. Regression test:
  `blame_of_an_uncommitted_edit_inside_a_committed_block_keeps_the_author`.
- **G45 — an isolated hunk must be re-anchored before `git_apply`**: split_patch
  keeps each `@@ -a,b +c,d @@` header from the FULL diff, so a later hunk's `+c`
  includes the line shift of the earlier hunks — libgit2's apply starts its search
  at `c` and, unlike `git apply`, does not hunt for the preimage elsewhere, so
  "hunk at line N did not apply" for every hunk after the first (issue #22: Stage
  hunk and Unstage hunk both hit it). isolated_hunk_patch rebuilds the header with
  `+a` (the index side is the old side for both the forward stage diff and the
  reversed unstage diff), keeping `+c` only when the old side is empty. This is what
  single_line_patch already did for line ops. Regression test:
  `stage_and_unstage_a_later_hunk_in_a_multi_hunk_file`.
- **G43 — sidebar drag-and-drop does not work on Linux under Wayland**: a user on
  Debian sid / GNOME 50 / Mutter (Wayland) reported that dragging `upstream/main`
  onto `main` shows GTK's no-drop X cursor and never opens the drop dialog (issue
  #20, 2026-09-13). Our drop target is gated on React state, not on dataTransfer
  types, and with `dragDropEnabled: false` wry attaches no GTK drag handlers, so
  WebKitGTK's own HTML5 DnD is in charge — and that has been unreliable under
  Wayland for years. Nothing to fix in the app; every drag gesture must have a menu
  equivalent (merge, rebase and fast-forward all live in the branch right-click
  menu, which is what the user settled on). Untested on X11.
- **G41 — the local gate is macOS; two things only CI catches**: (1) an import used
  solely inside a `#[cfg(target_os = "macos")]` item is an unused import on Linux
  and Windows, and clippy runs with `-D warnings` there — qualify the type inline
  (`std::path::PathBuf`) or gate the `use` with the same cfg. (2) A test fixture
  that shells out to `git clone` gets Windows git's `core.autocrlf=true` checkout,
  so setting autocrlf off AFTER the clone is too late: the next `commit_all` in
  the clone silently commits the CRLF file and a rebase onto LF content reports
  conflicts on Windows only. Clone with `git -c core.autocrlf=false clone …`
   (see `clone_of` in tests/git_engine.rs). Both broke the 0.13.0 release commit's
   CI on 2026-09-12 and were fixed in follow-up commits; the Release workflow only
   runs `tauri build`, so the tagged artifacts were unaffected.
- **G46 — never `mise use` the AppImage file, and children must not inherit the
  AppImage runtime env**: typing the built file as a bare command on a zsh + mise
  machine can make mise treat the filename as one of its shims
  (`mise ERROR gitmoire.AppImage is not a valid shim`), and following the error's
  own advice with `mise use gitmoire.AppImage` registers a bogus tool name that
  makes the error persistent — recovery is deleting that entry and `mise reshim`.
  Launch the AppImage by explicit path, a dotless symlink
  (`~/.local/bin/gitmoire` → the versioned `.AppImage`), or the in-app CLI
  installer. Separately, the runtime + linuxdeploy's AppRun/GTK hook export
  `APPIMAGE`/`APPDIR`/`OWD`/`ARGV0`, `PYTHONHOME`, `GDK_BACKEND=x11`, `GTK_THEME`
  and prepend the mount to PATH, LD_LIBRARY_PATH, XDG_DATA_DIRS, PYTHONPATH,
  PERLLIB, QT_PLUGIN_PATH, GST_*, GTK_*/GIO_* — every child used to inherit them.
  `PYTHONHOME` alone made every Python script in the terminal fatal (zsh
  plugins like alias-tips spewed on each command) and the mount's `usr/bin`
  shadowed the system `xdg-open`. `proc::appimage_env_overrides` now removes
  the launcher vars and filters mount entries out of *any* variable pointing
  into `APPDIR`; `proc::hidden`, the terminal PTY shell and `search_path` all
  apply it, so mise, git, ssh, editors, agents and AI CLIs spawned from inside
  the AppImage behave exactly as outside it. Don't whitelist var names — the
  generic "value contains APPDIR" scan is what catches new linuxdeploy hooks. `cli.rs`
  `launch_target` still reads the app's own `$APPIMAGE` and is unaffected.
- **G47 — no git operation runs hooks except an opt-in commit**: libgit2 never
  executes hooks, so gitmoire's commits, fetches, pulls and pushes have always been
  hook-free even though the Toolbar's yolo-amend says "hooks skipped" (it was a
  narrative, not a behaviour). DMS-018 adds a per-repo `Run hooks on commit` toggle
  (`runHooksOverrides`, default off); when on, the final commit step shells
  `git commit --file -` through `proc::hidden` so `pre-commit`, `prepare-commit-msg`
  and `commit-msg` run, and a non-zero exit is returned as `AppError::HookFailed`
  (code `hook_failed`, message = combined stdout/stderr) for `HookFailedDialog`
  (retry, or skip with `--no-verify`). Push and fetch stay on libgit2 because account
  auth is injected through libgit2 callbacks — shelling `git push` would bypass the
  connected accounts. Regression tests: `commit_reports_hook_failure_output`,
  `commit_runs_successful_hooks_when_enabled`, `amend_runs_hooks_only_when_enabled`,
  `hooks_list_honours_core_hookspath`.
- **G48 — custom actions are user-authored argv, never shell, never imported from
  the repo**: `CustomAction` (global `customActions` plus per-repo
  `repoCustomActions`, per-repo overriding by id) runs a program with an argument
  vector — `{repo}`/`{branch}`/`{sha}`/`{file}` are substituted per argv element in
  TypeScript and passed straight to `term_create` or `action_run_background`, so a
  hostile branch name stays a single argument and can never be word-split or
  interpreted by a shell. `confirm: true` routes through `confirmDialog`. Importing
  actions from a repository file (`.gitmoire/actions.json`) is explicitly out of
  scope for v1 — repo-supplied code execution needs a trust prompt first. This shape
  is the intended seed of the DMS-007 plugin-host command contract. Regression tests:
  `tests/unit/actionExpand.test.ts` (hostile names), `tests/unit/actionSettings.test.ts`
  (override precedence), `action_run_background_captures_output`.

- **G47 — the AppImage must not bundle `libwayland-*`**: CI builds on Ubuntu, so
  linuxdeploy copies Ubuntu's libwayland-client/cursor/egl/server into the
  AppImage. On Arch (Mesa + a newer compositor) the bundled WebKitWebProcess
  then aborts with `Could not create default EGL display: EGL_BAD_PARAMETER`
  while the main process lingers (single-instance lock → relaunches silently
  "do nothing"). A local `tauri build` links the system libs, which is why it
  worked there. `scripts/patch-linuxdeploy-gtk.sh` appends a `find "$APPDIR"
  ... -name 'libwayland-*.so*' -delete` to the cached GTK plugin (it runs after
  lib deployment, before the AppImage is packed) and seeds the plugin into
  `~/.cache/tauri` on fresh runners. The strip must walk the whole AppDir: the
  original fixed `usr/lib*/` globs missed a copy once `ubuntu-latest` became
  26.04 (gitmoire-releases run 44394941423). The releases repo's
  `build-release.yml` extracts the built AppImage and fails, listing the paths,
  if any `libwayland-*.so*` is present. Diagnose with `coredumpctl` + running the AppImage
  from a terminal. EGL/GBM/GL are already excluded by linuxdeploy's excludelist.

- **G48 — `patch-linuxdeploy-gtk.sh` must verify the patched plugin with
  `bash -n`**: the python rewrites were written against an old plugin copy, so
  on a fresh runner (seeded current master, `$APPDIR/${var/...}` form) the
  appended closing `fi` patterns silently missed and left unclosed `if/else`
  blocks. linuxdeploy then died with a cryptic `failed to run linuxdeploy` on
  Linux only, while local builds kept working off the stale `~/.cache` copy.
  Every multi-line rewrite is now one atomic regex, the patch applies to a temp
  file that must pass `bash -n` before replacing the cache entry, unrecognized
  block shapes exit non-zero, and `tauri-build.mjs` aborts on patch failure
  instead of compiling for 7 minutes first. Broke CI runs 38300940398+.

- **G48b — appended plugin snippets must leave exit status 0**: the GTK plugin
  ends with whatever `patch-linuxdeploy-gtk.sh` appends, so its last command is
  the plugin's exit code. A trailing `[ -e AppRun.wrapped ] && chmod ...` that
  found no file made the plugin exit 1 and the Linux release build died with
  `failed to run linuxdeploy` (runs 50871601558, 50871629868, after a5f5a290).
  Use `if ...; fi` and finish with `true`.

- **G48c — AppImage permission checks must read stored squashfs modes, not
  `--appimage-extract` output**: the continuous type2 runtime prepended to
  release AppImages masks extracted directory modes to `0700` regardless of
  the modes stored in the squashfs (verified against the shipped v1.1.1
  AppImage: stored dirs are `0755`, extracted dirs are `0700`), so the CI
  verify step false-failed every directory and killed the Linux release
  (run 50908303912, v1.2.1). The one real stored defect is `AppRun.wrapped`
  at `0770`: Tauri downloads `AppRun-<arch>` into its cache with mode `0770`
  and the appimage plugin copies it into the AppDir after the GTK plugin
  runs, so no plugin-tail chmod can fix it. `scripts/tauri-build.mjs`
  pre-seeds the cache file from the `apprun-old` binary release and chmods
  it `0755` before bundling (the bundler reuses the cache), forces umask
  `022`, and the workflow now verifies stored modes by scanning the
  AppImage for the squashfs payload and parsing `unsquashfs -ll` instead of
  extracting. Repacking the finished AppImage was rejected: `appimagetool`
  versions and runtime flavours (Tauri's 31 KB `apprun-old` vs the 944 KB
  continuous runtime) only pair up in the exact combination the plugin
  already uses, and a mismatch produces images the runtime cannot extract.

- **G48d — the Linux release builds on `ubuntu-22.04`, not `ubuntu-latest`**:
  linuxdeploy bundles the runner's libraries but never glibc, so the runner
  sets the minimum glibc users need. On `ubuntu-latest` (26.04) the v1.2.2
  AppImage requires glibc 2.43. The AppImage catalog tests on 22.04 (2.35).

- **G49 — Linear rides the existing secret and HTTP plumbing, and agent prompts
  are pasted, never submitted**: the Linear personal API key reuses the AI-key
  keyring namespace (`ai:linear` via `ipc.aiKeyGet/aiKeySet`) so no new Rust
  command or keychain entry shape was needed; per-repo project mapping
  (`linearProjectByRepo`) is plain persisted settings, keyed by the main repo
  path like the worktree setup scripts. GraphQL goes through the `http_request`
  proxy (desktop) so the `authorization` header never touches CORS. Issues are
  fetched assigned-to-viewer and sorted client-side by priority rank then
  recency, with a fallback to unfiltered fetch plus client-side project filter
  when the combined filter shape is rejected. The worktree agent prompt is
  written with `term_write` and no trailing newline after first PTY output
  (+1.2s) with a 5s fallback — opencode and claude code both accept this as
  editable input text; never append `\r`, the user submits. The prompt is
  consumed take-once (`consumeInitialPrompt`) so re-attaching the tab never
  re-pastes. Regression tests: `tests/unit/linear.test.ts`.

- **G64 — Linear write-back is opt-in, non-blocking, and branch-keyed (DMS-576)**:
  `linearWritebackEnabled` defaults off in settings. When on, starting work from a
  Linear issue (worktree dialog with a linked issue, or orchestrator with a picked
  Linear issue) moves the issue only from `triage` / `backlog` / `unstarted` (live
  `issue.state.type` from GraphQL, not cached list data) to the team `started`
  workflow state with the lowest `position` (`team.states(first: 50)` paginated
  while `hasNextPage`). Branch mapping uses the local branch name (`effectiveBranch`
  in the worktree dialog), is skipped for orchestrator runs on `main`/`master`
  without a worktree, cleared when a new worktree is created on a branch with no
  Linear issue, and capped at 200 entries by `linkedAt` in persisted
  `linearIssueByBranchKey`. Creating a PR in gitmoire attaches via
  `attachmentLinkGitHubPR` or `attachmentLinkURL` (Linear dedupes by URL); PRs opened
  outside the app (e.g. `gh pr create` in a terminal) are not linked. Mutations check
  `success: false`. UI entry points call `notifyLinearWorkStarted` /
  `notifyLinearPullRequestLinked` fire-and-forget with toasts on failure.
  Regression tests: `tests/unit/linearWriteback.test.ts`.

- **G46 — orchestration bus is a file log, not an IPC channel**: `gitmoire agent …` runs headless (like the commit/yolo wizards) and appends to `<config>/orchestration/messages.jsonl`; the GUI tails it. `inbox`/`wait`/`plan` therefore work with no round trip to the window and survive an app restart (records older than 10 min are not replayed). The CLI wakes the app only when `app.alive` (touched every 400ms) is stale. Only complete `\n`-terminated lines are consumed; the per-agent inbox cursor is a byte offset in `cursor-<run>__<name>.txt`.
- **G47 — orchestrated agents auto-submit a one-line pointer**: unlike the take-once initial prompt (user submits, no `\r`), orchestrator/worker launches type `Read <brief file> and carry it out` + `\r`. The full brief lives in `<config>/orchestration/runs/<run>/<callsign>.md` so multi-line text never goes through the PTY (each newline would submit). Safe because the user explicitly launched the orchestrator and approved the battleplan.
- **G48 — Windows `cmd` shim forwards `agent` args via `for /f` on `%*`**: quote-heavy prompts can still break; the skill tells agents to use `--prompt-file`.
- **G50 — interactive rebase continue is delegated to the git CLI**: libgit2 cannot resume a rebase that git itself started with `-i` (edit/break/reword stops). `rebase_continue_impl` detects `rebase-merge` via `interactive_rebase_dir`, refuses while conflicts remain, probes `git --version` through `proc::hidden` first (so a missing git never leaves HEAD amended), folds staged changes into the stopped commit with `commit::amend` only when the `amend` marker exists and the index differs from HEAD, then runs `git rebase --continue` with `GIT_EDITOR=true`. Regression tests: `rebase_continue_*` in `git_engine.rs`.
- **G51 — submodule auto-sync rules**: `misc::with_submodule_sync` wraps checkout/merge/rebase/cherry-pick (`cherry_pick_many` syncs once after the batch)/revert/stash apply+pop, and `reset` only for `--hard` (git does not move submodules on soft/mixed). `submodule_autosync` skips submodules that are dirty, that the user moved off the previously recorded commit, or while the index has conflicts. Missing commits are fetched at most once per submodule per operation, with a 30s deadline enforced in the transfer/sideband progress callbacks; any failure or timeout is non-fatal and leaves the submodule untouched.
- **G52 — pull preview design**: `remote::pull_preview` fetches, then simulates the pull in memory (`merge_commits` for merge, per-commit `merge_trees` replay for rebase) so the working tree is never touched, and reports conflicting and dirty files. `pullGuarded` (toolbar, palette, shortcut, push-rejected pulls) calls it, optionally prompts, then calls `remote_pull` with `skipFetch: true` so one Pull click is one network fetch. Callers that pull without a preview keep the default (fetch inside `pull`).
- **G53 — stats index is a per-repo SQLite cache, validated by ancestry (DMS-582)**: `core/stats.rs` writes `<config>/stats/<fnv1a(canonical path)>.sqlite` (tables `commits`, `commit_files`, `meta`; a `schema` version mismatch wipes it). `index` walks `HEAD` oldest-first (`TOPOLOGICAL|REVERSE`) skipping oids already stored, so a cancelled run resumes without redoing work; `meta.tip` and the codebase makeup are written only after a complete pass. On the next open the cached tip is hidden from the walk only when `graph_descendant_of(HEAD, tip)` holds, otherwise (rebase, force-push, reset) the tables are wiped and rebuilt. Merge commits store no line counts (their first-parent diff would double count) but keep `parents` so the exclude-merges toggle can drop them. Binary deltas, lockfiles, `node_modules/`-style segments, minified files and anything with `linguist-vendored` or `linguist-generated` (via `.gitattributes`) are skipped for churn and LOC. `.mailmap` is applied at index time (`Repository::mailmap`) and emails are stored lowercased, so aliases in user stats match case-insensitively. User stats read each recent repo's own index and report unindexed ones in `missing` instead of walking history inline. Agent runs live in `<config>/agent_runs.sqlite` (`core/agent_runs.rs`); only the orchestra engine writes them (`recordAgentRunStart/End`), never trailer sniffing. Indexing cost (release, no LTO, 4,419-commit repo with large asset commits, single clean pack): full index 70 s, cached reopen 18 ms, repo stats query 127 ms; `git log --numstat` on the same repo takes 14 s, so expect roughly 5x native numstat. A repo with hundreds of packs and thousands of loose objects is 2-3x slower still (164 s here) because libgit2 probes every pack per lookup; run `git gc` first. Re-run with `GITMOIRE_STATS_BENCH_REPO=<path> cargo test --release --test git_engine stats_index_benchmark -- --ignored --nocapture`. Regression tests: `stats_*` in `git_engine.rs`, unit tests in `stats.rs` and `agent_runs.rs`.
- **G54 — Git LFS paths go through the git CLI because libgit2 runs no filters (DMS-563)**: libgit2's `index.add_path` and `CheckoutBuilder` never run clean/smudge filters, so a `filter=lfs` file staged in-process is committed as a raw blob and a checkout leaves pointer text in the worktree. `core/lfs.rs` detects LFS (`get_attr("filter")` == `lfs` per path; repo-level `detected` scans `info/attributes`, a bounded walk of worktree `.gitattributes` files and the index) and routes whole-file staging of LFS paths (`stage_file`, `stage_files`, directory entries, `stage_all` as `git add -A`) through `git add` via `patch::run_git`/`proc::hidden` when `git lfs version` succeeds. This is the second sanctioned CLI exception after G50; without git-lfs the libgit2 path stays as the fallback. Guards: `commit_create`/`commit_amend`/`commit_batch` take `confirmLfs` and fail with code `lfs_unconfirmed` when a staged LFS path's index blob is not a pointer. A pointer is under 1024 bytes with the version line plus `oid sha256:<64 hex>` and `size <digits>` lines (a header-only or ordinary file starting with the version line is raw). `commit_amend_message` is not gated because it reuses the tree. Atomic commits pre-scan the whole plan before `reset_index_to_head`: LFS paths are whole-file units (`inventory` forces `splittable: false`), a hunk unit on one fails with `lfs_unsupported`, and a plan that would store raw blobs (no `filter.lfs.clean` configured, or no git-lfs) fails with `lfs_unconfirmed` with the index untouched. Staging of LFS units in a batch goes through `lfs::add_paths` when `lfs::pointer_cli_workdir` is set, and the staged blobs are checked again before each commit. Hunk/line stage and discard of an LFS path fail with `lfs_unsupported` (the patch would be built from pointer text vs real content), so the UI must stage the whole file. The paths below run `lfs::smudge_repo` (whole tree) or `lfs::smudge_path` (one file) best-effort after they succeed. Whole tree: checkouts (`do_checkout`, `fast_forward_and_checkout`, detached checkout, merge fast-forward, PR checkout, end of `pull_with`), `reset --hard`, stash apply/pop, and discard of several files, staged files or all (`discard_files`, `discard_staged_files`, `discard_all`, `discard_staged_all`). Single file: `discard_file`, `discard_staged_file` and `checkout_file`, which run `git lfs checkout -- <path>` with a 30s timeout so a large repo's other pointers are not re-smudged. The whole-tree call runs `git lfs checkout` with a 120s timeout. Both run local objects only and ignore failure. Follow-ups, not smudged yet: cherry-pick, revert, non-fast-forward merge and rebase. `git lfs pull` (network fetch of missing objects) is out of scope. Both helpers first run the `detected` check, which walks the worktree (bounded) on `stage_all`, folder staging and every `smudge_repo` in a repo that only has a non-LFS `.gitattributes`; repos without LFS otherwise pay only the cheap sources. `detected` checks info/attributes, index `.gitattributes` blobs and the root `.gitattributes` before that walk, and walk caps report "not detected". The `git lfs version` probe is cached for 60 s, so `lfs_status` spawns nothing in repos without LFS. Regression tests in `tests/git_engine.rs`: `lfs_snapshot_detects_declared_filters_and_changed_paths`, `lfs_commit_of_raw_blobs_needs_confirmation`, `lfs_amend_of_raw_blobs_needs_confirmation`, `lfs_staging_writes_pointers_when_git_lfs_is_installed`, `lfs_smudge_restores_content_over_pointer_text`, `lfs_smudge_is_a_no_op_without_lfs_filters`, `lfs_paths_refuse_hunk_and_line_operations`, `lfs_pointer_detection_requires_oid_and_size`, `lfs_atomic_commit_of_binary_path_needs_confirmation`, `lfs_atomic_commit_stores_a_pointer_when_git_lfs_is_installed`, `lfs_rejected_atomic_plan_leaves_the_index_untouched`, `lfs_discard_and_reset_restore_content`, `lfs_staging_a_folder_writes_pointers_for_lfs_files_inside`, `lfs_stage_file_writes_a_pointer`, `lfs_staging_without_a_clean_filter_is_refused_by_the_commit_guard`, `lfs_mixed_atomic_plan_is_rejected_before_any_mutation`, `lfs_discard_single_file_restores_content` (the git-lfs ones skip when `git lfs version` fails).
- **G55 — replay renders one canvas for player and exports (DMS-620)**: `history_replay` returns a compact oldest-first walk (capped at 50,000) and `buildReplayModel` samples it to 600 nodes, keeping first/last, merges, forks, branch points and ref tips and reconnecting parents to the nearest kept ancestor before running `GraphLayout`. `drawReplayFrame` is the only renderer: `ReplayPlayer` calls it per frame on a silent canvas and the exporters call it on an offscreen canvas, so files match the preview. `ReplayPlayer` does not construct an `AudioContext`, because replay has no audio and Linux WebKitGTK can abort when no GStreamer audio sink is installed. Exports avoid `@remotion/web-renderer` because it sends a usage event even with a free license; GIF goes through `gifenc` at 15 fps, MP4 through mediabunny `CanvasSource` and is disabled when WebCodecs cannot encode H.264 at the chosen size (older macOS WebKit, some WebKitGTK builds). Global replays tag merged commits with their source index and label; `buildReplayModel` lays out each repository separately into a contiguous lane band colored by source, and `drawReplayFrame` draws each repo's logo (or its initial) beside its band as that repo's first commit is revealed. Single-repository replays keep the original ungrouped layout.
- **G56 — the graph dock terminals are shared with Agents, not copied**: dock panes live in `features/terminal/store.ts` (per-repo pane ids, active pane, spawn program/cwd) instead of component state, so the Agents tab bar can list the selected repo's panes as collapsible chips (`Terminal N · program`). Selecting a chip attaches the SAME xterm session (and live PTY) into the Agents main area via `spawnDockShell`/`attachSessionToHost` — the container moves hosts, never a second shell — and closing a chip kills that pane through the store so the dock and Agents stay in sync. Selecting an agent tab or switching repo clears the dock selection; while a dock pane is shown, split/close/cycle-pane shortcuts target the dock.
- **G57 - Herdr layouts install headless and are registered, never overwritten**: `gitmoire add layout <repo>` (`cli.rs` `AddLayout`, dispatched in `dispatch_headless` before the Tauri builder like the wizards, so no `CliRequest` frontend variant exists) resolves owner/repo, git URL (including `github.com/.../tree/<branch>/<subdir>`), or a local path, clones remotes into `<config>/herdr-layouts/<owner>-<repo>` via `remote::clone` (existing clones fetch fast-forward only and refuse dirty trees), and registers the repo both as a project directory and in `ProjectsState.herdr_layouts` (`#[serde(default)]`, deduped by clone path) for future list/update/remove verbs. The engine is tauri-free (`core/herdr_layout.rs`, explicit base dirs like `projects.rs`): it discovers `layouts/*.json`, expands transitive mod references found in those mods' JS, and prints an audit (exec programs, fetch, credential use, writes) before installing. Installs stage each mod whole on the same volume then move it in, per Herdr's hot-reload behaviour; name clashes rename (layout file, `mod` refs, `mods/<name>/` asset paths, quoted mod names) and never overwrite — except that a content-identical existing install is adopted (app-generated extras like `jsconfig.json`/`*.d.ts` ignored), and shipped/external mods already in the Herdr home (e.g. `changes`) satisfy references without being installed. `keys.json` merges section-wise with existing bindings winning unless `--force`. The `extras/claude-code/herdr-statusline.*` contract copies the wrapper (`.ps1` on Windows without `jq`), backs up `~/.claude/settings.json`, and wraps — never replaces — any existing `statusLine`. Finally `herdr-app check` gates the switch (`herdr-app` discovered on PATH, `~/.local/bin`, or `%LOCALAPPDATA%\Programs\herdr-app` on Windows); a failed check leaves files installed but unswitched with exit 1. Battleplan: `_potions/herdr-layouts.md`; acceptance fixture `mortalius/herdr-of-the-storm` (14 mods, commit-pinned in the registry). Follow-on verbs use the same registry: `gitmoire layout list|switch|update|remove` (headless, same dispatch) resolve a target by installed/source layout name or source against `ProjectsState.herdr_layouts` (exact, then case-insensitive, then clone folder name; ambiguous matches error listing names); `update` reuses the add pipeline after a fetch fast-forward of the recorded URL (refusing dirty clones, idempotent at the pinned commit, `--dry-run` never fetches) and preserves the original source/URL in the rewritten entry; `remove` plans before deleting — layout/mods shared with another registry entry and files whose content no longer matches the clone source (located by a bounded walk for `layouts/<name>.json` / `mods/<name>`) are kept and reported unless `--force`, keys and the statusline wrapper are never auto-removed, and `--purge-clone` deletes the clone only when it lives under the managed `herdr-layouts` root. `herdr.dev/layouts/<owner>/<slug>` gallery pages resolve without scraping: the slug's `--`-separated tail is the in-repo subdir (`owner/repo--sub/dir` → `github.com/owner/repo` tree subdir), matching the gallery's own one-line install URLs. The Settings → AI Assistant "Herdr layouts" card (`HerdrLayoutsCard`) drives the same engine through `herdr_layout_preview/add/switch/update/remove_plan/remove` commands: preview clones/fetches first, then captures a dry run so the audit and install plan are reviewed before install is enabled; add/update/switch/remove capture the runner output for display and always pass `yes` (the click after review/confirm is the consent; remove confirms via the shared confirm dialog with the plan's file list, and never purges the clone or removes edited files from the UI).
- **G58 — Agents gets a movable-section right sidebar, and its Git pane splits into resizable subsections**: Agents already had a left stack (`AgentsSidebarStack`) with collapse/resize/hide per section; the right sidebar reuses that stack with a `side` prop instead of a second implementation, partitioned by `sectionSides` (default left) in `sidebarLayout.ts`. Sections move three ways — drag by the header grip onto the other stack, right-click the header ("Move to … sidebar"), or the sidebar settings menu / Settings → Appearance per-section switches — and moving to the right also opens the right panel and unhides/expands the section. `rightSidebarOpen`, sides, and heights persist in the agents store; the repository view is untouched (its Inspector is already the right sidebar). Inside the Git section, Worktrees/History/Working changes are now collapsible subsections with drag dividers (double-click resets), reusing `resizeAdjacent`; their open state and heights persist as `gitSections`/`gitSectionHeights`, and `MiniCommitGraph` gained `hideHeader` so the subsection header replaces its built-in one.

- **G59 - gitmoire ships its own Herdr pack with a dark-magic theme, graph/agents/spaces mods, and config-matched repo logos (DMS herdr-layouts)**: \herdr/\ in the repo root is a gallery-shaped pack installable via \gitmoire add layout ./herdr\: two layouts on the bundled \	hemes/dark-magic.json\ theme (design-token palette + 16 ANSI colors; the installer validates/copies/renames it like mods), \mods/gitmoire-graph\ (gitmoire graph anatomy: fixed refs column with Badge-style chips paired local+remote, corner rails, tail band, drag-resizable refs/graph columns persisted in shared state, density panel/full via block props, per-author identicon photos, faded logo backdrop, JetBrains Mono, repo logo + \gitmo open\ header button), \mods/gitmoire-agents\ (priority sections, sub-agent trees, wizard avatars: per-client \seededWizardAvatar(id, color)\ files for claude/codex/gemini/opencode/antigravity/cursor matching \gentStyle.ts\, varied session-seeded wizards otherwise, Previous sessions tracked in shared state and Installed agents from \knownAgents()\), and \mods/gitmoire-spaces\ (a clone of Herdr's shipped spaces mod with mono font, gitmoire active-row styling, and repo-logo tiles). Assets under \mods/gitmoire-graph/icons/\ are generated by \herdr/tools/generate-mod-assets.mjs\ from the design-system Logo and dark-magic-avatars. Repo logos: Herdr mods cannot read the multi-MB \projects.json\ (1 MiB \
eadTextFile\ cap), so \projects::sync_logo_exports\ (called from \list\) decodes each logo into \mods/gitmoire-graph/icons/repos/\ under the Herdr home and writes a small fingerprint-cached \
epo-logos.json\ index (normalized repo path -> \mods/...\ relative path) in the app config dir; the mods match it against the opened repo (graph header, space tiles, agent row badges). Natively, \gitmoire-graph\/\git-graph\ classify as the graph slot (\MiniCommitGraph\), \gitmoire-agents\ as agents-list, and \gitmoire-spaces\ as repositories in the Agents Herdr renderer.
- **G60 - sidebar sections reorder by dragging in both the Agents and graph views**: Sections in both sidebars live in one persisted order (`sidebarSectionOrder` in the ui store for the graph sidebar, `sectionOrder` in the agents store for Agents); rendering filters that order by visibility/side, and `orderedIds`/`orderedSectionIds` append any missing canonical ids so new sections slot in at their canonical place. The graph sidebar's hardcoded JSX blocks became a `sectionBlocks` record rendered through the ordered ids, replacing source order with DOM order (no CSS `order` tricks, so tab order matches visuals). Dragging starts from the existing `SidebarSection` grip; the shared component gained root drag-over/drop handlers plus a `dropPlacement` insertion line, with placement resolved against the section header (`sectionDropPlacement`), so drop-on-body lands after and drop-on-header-top lands before. In Agents the order is global and sides filter it: dropping on a section in the other sidebar moves across and inserts there, dropping on empty stack area appends (`dropSectionOnSide`). Right-click headers gained Move up/Move down in both views as the non-drag path, and every Reset-to-defaults now also resets the order.
- **G61 - Vibe CLI, per-agent visibility, and devicons brand marks**: Mistral's `vibe` binary joins `AGENTS` in `ai_cli.rs` and `CLI_AGENTS` in core; non-interactive completions use `vibe --output text --trust [--model …] --prompt <text>` with the prompt as the last argument. Vibe prints one JSON object per message in `--output streaming`, so it stays `streamsStdout: false` and uses `complete()` only; `--trust` grants temporary folder trust in programmatic mode (the engine runs CLIs from a temp cwd), and no `--auto-approve` is passed so analysis runs cannot edit files. Interactive launches send the prompt as typed input like Claude/Gemini. Per-installed-agent visibility is a persisted `hiddenAgents` id list in the agents store (sanitized to `^[a-z0-9-]{1,32}$`); the sidebar's Installed section, Add agent dialog and command palette filter by it, each list has a hidden/restore menu, and summon shortcuts keep working for hidden ids. Built-in agent defaults now use devicons (`@dev.icons/react`) instead of seeded wizard avatars: `KNOWN_AGENT_STYLES.icon` holds a `devicon:<id>` token resolved by `AgentIcon`, `agentStyle.ts` owns the lightweight id set, and `devAgentIcons.ts` owns the heavy component map so settings-store tests never load the icon bundle. An explicit emoji/avatar override still wins, and the style editor has a Brand mode to go back. Regression tests: `cliAgents.test.ts`, `hiddenAgents.test.ts`, `wizardAvatar.test.ts`, and `accepts_vibe_cli` in `ai_cli.rs`.
- **G62 — Ctrl+Shift+T reopens the last closed tab instead of the theme picker**: every closable surface pushes onto one session-only stack (`features/ui/closedTabs.ts`, newest first, capped at 30) from its existing close path — center tabs in `ui.closeCenterTab` (editor file, working-change/commit diff, file history/blame, each tagged with the repo path the repository page publishes as the closed-tab context), dock terminal panes in `terminal.closePane` (spawn program/cwd kept, args dropped with the label-only spawn record), agent tabs in `closeAgent`/`closeAgentPane`/`closeAllForRepo` (archive and new-tab pages excluded), and repository tabs in `repoActions.closeRepo` (the user-facing close; direct `closeRepoTab` cleanups after failed opens and worktree deletions are not recorded). Bulk closes (`closeAllCenterTabs`, also fired on every repo switch) never record. Reopening (`features/ui/reopenClosedTab.ts`, bound app-wide in `App.tsx` and claimed from xterm via `appShortcutClaim`) takes the newest entry applicable to the current route: repo route reopens center/dock entries for the current repo plus any repo tab; Agents route reopens agent tabs, dock panes for the launch repo, and repo tabs; Home/Stats reopen repo and agent tabs. Non-applicable entries stay on the stack for their own context; a repository that fails to open goes back on the stack. The theme picker loses its shortcut and stays reachable from the command palette. Regression tests: `tests/unit/closedTabs.test.ts`, `appShortcutClaim.test.ts`.
- **G70 — squash merge stages without a merge commit (DMS-566)**: `branch::merge(..., squash: true)` refuses tracked staged or unstaged worktree changes, applies the merge to the index, calls `cleanup_state()` so `commit_create` stays single-parent, writes `SQUASH_MSG` and `.git/gitmoire-squash-pending.json` (HEAD oid, branch, undo token), and snapshots `work`, pre-merge `index`, and post-squash `staged` trees under `refs/gitmoire/squash-undo/<token>`. `squash_merge_pending` is true only while that file exists, HEAD and branch still match, and the index differs from HEAD or has conflicts; stale sessions are cleared on checkout, reset, and undo paths without touching `repo_info` during read. `merge_squash_undo` verifies HEAD, index, and tracked worktree match before restoring. Commit, abort, and squash undo delete the pending file and only that squash's undo refs (not the whole `squash-undo/*` glob). Squash abort snapshots tracked post-squash edits through `discard::record` before hard-resetting HEAD. `merge_message` reads `SQUASH_MSG` only while `squash_merge_pending` is true.
- **G71 — gitmoire-owned interactive rebase pause (DMS-567)**: `rebase_interactive` replays in memory via `sign::create_commit(None, …)`; untracked overwrite (including untracked paths under a parent that the target tree holds as a file) is refused before pause state is written or the branch moves. On start/continue failure after moving the branch, the branch is rolled back to the pre-apply tip when possible and pause state is cleared unless rollback fails (Abort remains available). Continue stages tracked worktree edits (including deletions) before amend. Conflicts during continue keep the pause file and edited tree with an accurate message.
- **G72 — conflict resolver base text (DMS-568)**: `conflict::read` caps size only on the ancestor blob; the working-tree file is read in full with errors surfaced. `base_unavailable_reason` distinguishes no ancestor, binary, too large, non-UTF-8, and index errors; empty base text is shown when valid.
- **G73 — discard undo via Time Machine snapshots (DMS-564)**: Multi-hunk discards use one `discard::record` via `discard_hunks`. `captureDiscardUndo` awaits snapshot capture (and skips undo when listing fails); partial discards still record a snapshot on failure. Discard and squash merge undo entries are not placed on the redo stack.
- **G74 — force push uses a lease before and during push (DMS-565)**: `remote::push` with `force` compares the live remote tip by connecting to the push URL (anonymous remote when it differs from fetch) and matching `refs/remotes/<remote>/<branch>`, then always supplies `ForcePushLease` in negotiation when the pre-push check passes (zero advertised `PushUpdate::src` skips the lease for a missing branch; a tip that appears before push is refused). `forceAnyway` skips both checks.
- **G78 — tags list in semver-aware descending order and delete from remote (DMS-571)**: `misc::tag_list` parses optional leading `v`/`V` before digit runs through the `semver` crate, sorts semver tags ahead of non-semver names (raw descending string compare for the rest), and keeps annotated/lightweight metadata unchanged. `remote::delete_tag` pushes `:refs/tags/<name>` through the same hook-aware push path as branch deletion (`remote_delete_tag` / `ipc.deleteTagRemote`). The sidebar tag menu adds destructive “Delete from remote” with confirm — a submenu picks the remote when several exist, otherwise `origin` or the sole remote. Regression tests: `tag_list_sorts_semver_tags_descending`, `remote_delete_tag_removes_tag_from_bare_origin` in `git_engine.rs`.
- **G79 — clone depth/recurse and submodule lifecycle (DMS-570)**: `remote::clone` accepts optional positive `depth` (libgit2 `FetchOptions::depth` for network remotes; local paths use `git clone --depth` with a canonical `file://` URL because libgit2's local transport ignores shallow fetches) and `initSubmodules` (post-clone `git submodule update --init --recursive`, forwarding depth). `protocol.file.allow=always` is passed to git only for local / `file://` clone or submodule URLs (never for `https://`, `ssh://`, `git@`, etc.) so untrusted remotes cannot exploit malicious `.gitmodules` `file://` entries (CVE-2022-39253). `misc::submodule_remove` never sets it; `submodule_init` and `submodule_add` set it only when the submodule URL is local / `file://`. `misc::submodule_init`, `submodule_add` (`git submodule add` via `proc::hidden` with `--` path/URL guards), and `submodule_remove` (forced deinit + `git rm`, drop `commondir()/modules/<name>` with path confinement; non-UTF-8 `.gitmodules` is an error) back the new commands and sidebar/dialog flows (`CloneDialog` depth + checkbox, `AddSubmoduleDialog`, submodule section menu). Regression tests: `clone_respects_shallow_depth`, `clone_initializes_submodules_when_requested`, `submodule_add_init_and_remove_round_trip`, `submodule_remove_works_for_uninitialized_submodule` in `git_engine.rs`.
- **G80 — working-copy inspector layout keeps file rows clickable under LFS and the commit box (Playwright baseline)**: demo mode always surfaces `LfsBanner` (`demoLfs` without git-lfs installed). The banner sat above the virtualized file list while the commit box’s resize handle used `absolute -top-1` with `z-10`, so both overlapped rows and intercepted clicks (CI run 51103421730). `LfsBanner` now scrolls inside the changed-files list; the resize handle is in-flow above the commit box padding. Working copy uses a `grid-cols-[minmax(0,1fr)]` / `grid-rows-[minmax(0,1fr)_minmax(0,auto)]` split between the changed-files scroller and the commit footer, with `min-w-0` on the inspector chain so commit actions wrap instead of widening the panel; Files caps tighter when Scripts is open; context menus render outside the grid so they do not steal a grid row. `CommitPrefixPicker` listboxes portal to `document.body` with fixed positioning so upward popovers are not clipped or blocked by the changes scroller. Virtual diffs set an explicit `height: total` scroll track and auto-jump to the first change once virtual rows paint (`focusScroll` + `scrollToFraction`/`scrollToIndex`). Agents Git subsections (G58) regained `role="region"` labels on Worktrees/History/Working changes. Playwright seeds `commitBoxHeight: 72` and collapses Files/Scripts via `tests/e2e/demoUiSeed.ts` for working-copy flows that click changed files; the scripts smoke test expands Scripts again; locators and hooks settings scope were refreshed for current UI.
- **G66 — unified task providers behind one adapter (DMS-583 slice 1)**: `packages/core/src/tasks` defines the normalized `Task`, `TaskProvider` interface, registry, provider metadata (capabilities, disconnect copy/settings affordances, reason-specific disconnect hints), `TASKS.md` parser (slug ids with collision suffixes, ignores fenced checkboxes), branch template + git-ref sanitization (`{id}-{slug}` default, collapses duplicate id/slug for TASKS.md ids), and link detection that prefers per-repo branch mappings then pattern matches on branch names when unambiguous. Built-in providers: `linear` (project-scoped assigned issues including completed/canceled for the tasks panel only; separate disconnect reasons for missing credentials vs missing project mapping) and `tasks-md` (repo-root `TASKS.md` via `read_file`, missing-file detection via engine `not_found` codes). Loads cache **unfiltered** tasks per `repoPath + linearProjectId` and filter locally (search/status/labels); full loads are cached ~60s and **coalesce** per source (concurrent non-forced `load` calls share one in-flight promise). **Repo-changed** reload merges only providers with `reloadOnRepoChange` (today `tasks-md`) into the existing bucket without touching Linear; partial reloads are sequenced per source key. When a full load completes after a partial reload or with one in flight, repo-sensitive provider rows are taken from the cache (or the later partial merge) instead of the stale full-fetch snapshot, and disabled providers stay omitted. Provider toggles prune/reload immediately via `onProviderToggle`. The sidebar **Issues** section appears when forge issues are enabled for the repo, a Linear project is mapped, or `TASKS.md` exists with the provider enabled — `tasksMdExistsByRepo` tracks presence from load results. `TasksPanelSection` renders all providers; Linear rows keep priority badges and the worktree/orchestrator/browser/prompt menu wired via `taskToLinearIssue` + sidebar menu state. Branch links extend persisted `linearIssueByBranchKey` with `{ provider, taskId, key }`; `linearIssueForBranch` returns null unless `provider === 'linear'`. Per-provider branch write-back hooks live in `src/features/tasks/providerHooks.ts`. Regression tests: `tests/unit/tasks*.ts`, `tests/unit/tasksStore.test.ts`, `tests/unit/branchFromTask.test.ts`, e2e `tests/e2e/tasks-panel.spec.ts`.
- **G63 — `Ctrl+A`/`Ctrl+P` git verbs claim the terminal, and context menus take an `R` reset chord**: stage-all moved from plain `A` to `ctrl+a` and push from plain `p` to `ctrl+p` (`shift+p` stays force push), so the single letters type into inputs and shells again. Both ids joined `appShortcutClaim`'s claimed set (xterm returns false for them, like the existing `alt+*` claims that already covered `Alt+A`), and their handlers in `RepositoryPage` use a suspension check that ignores terminal focus while still honouring dialogs, the palette, menus, diffs and the editor. On the repository route `Ctrl+P` is push, so the palette handler there ignores a ctrl-only P (macOS `Cmd+P` still opens it) and `mod+k` was added as a second palette key, freeing `mod+k` from the `?` overlay binding. With a commit, graph-ref or sidebar-branch context menu open, `useMenuResetChord` (`shared/resetChord.ts`) captures `R` then `H`/`S`/`M` within 1.5 s and runs the same guarded reset paths as the menu items (hard still confirms; the remote-branch ref menu's `R › H` routes to reset-to-remote); the sidebar branch menu gained the three reset items it lacked so the chord has a visible target there. Regression tests: `tests/unit/resetChord.test.ts`, `appShortcutClaim.test.ts`, e2e `gitflow-keys` (terminal override) and `reset-flow` (chords).
- **G67 — Windows CLI batch shims and discard with `core.autocrlf`**: `gitmoire.cmd` must ship with CRLF (`windows_shim` normalizes then rewrites every line to `\r\n`; `.gitattributes` sets `*.cmd` to `eol=crlf`) because `cmd.exe` label/`goto` parsing breaks on LF-only batch files. The Unix `.sh` shim and embedded `help.txt` stay LF-only (`shell_lf`). When `core.autocrlf` is not `false`, libgit2 checkout after discard can leave the worktree looking dirty (common on Git for Windows); `discard_all` may run a best-effort `git restore --worktree --ignore-unmerged -- .` from the repository workdir (skips empty indexes) so only the worktree is normalized and staged merge/index state is untouched. Errors from that sync are ignored so discard still returns real leftovers. Regression: shim line-ending tests in `cli.rs`, autocrlf discard tests in `git_engine.rs` including untracked-only empty index and mid-merge conflict with dirty cleanly-merged paths plus optional added file from the other branch.
- **G68 — window geometry persists without saving tray visibility (DMS-578)**: `tauri-plugin-window-state` `~2.4.1` (aligned with the Rust 2.11 stack) saves size, position and maximized only; the webview has no `window-state` capability. Plugin 2.4.1 already avoids applying a saved position when that rectangle is not on any monitor; gitmoire post-processes after restore via `window_placement::try_settle_window_clamp` on `Resized`/`Focused(true)` until the titlebar strip is usable (or becomes so after clamping) — it does not arm permanently on an early pre-restore event. Titlebar usability is the full top strip (window width × 48 logical px): each monitor must overlap at least 100×24 logical px of that strip (scaled) or the inner size is moved onto the nearest monitor; partly-off-left or dual-monitor straddling layouts are kept when the strip still meets that bar. Maximized on a vanished monitor is unmaximized first, then `outer_position` and `inner_size` are read (so the saved normal size is not the maximized frame), clamped onto the nearest panel if the titlebar strip is unusable, then maximized again. Minimum 960×600 stays logical×`scale_factor`; no runtime `set_min_size`. Linux/Wayland skips programmatic position. `subscribeWindowMaximized` + `useWindowMaximized` (beside `WindowControls`) sync the icons with one unlisten on teardown.
- **G69 — orchestration bus mirrors per-run logs and compacts the live tail (DMS-577)**: Logical offsets use `live.base` (only grows). `read_from` uses `physical = logical - base`, clamps below-base reads to the current tail, and returns logical end at EOF. `fs4` `.bus.lock`: exclusive for append/mirror/rotation/migration/purge recovery; shared for tail/`read_run`. Rotation is prefix-only with throttle `len ≤ max ∨ len < last_scan + growth`. Cut order is `messages.jsonl.rotate` written and `sync_all`, then `live.base.pending` via tmp+rename, then rename rotate over live, then commit `live.base`, then drop pending; `recover_rotation` discards tmp without pending, rolls pending+tmp forward, or commits pending alone when rename already happened. Active vs finished is judged from each run's per-run file, with archive-age staleness for crashed agents. Purge runs after rotation or at most hourly: per-run files older than `finished_archive_age_ms` and finished are removed; files larger than `run_max_bytes` with mtime past `run_active_ms` are trimmed when finished (drop `info`, keep lifecycle/plan kinds) without rewriting when nothing drops; other runs are skipped without parsing. Mirror failures truncate the live file via a write handle. Rotation/purge housekeeping errors do not fail an append once the line is durable on live and mirror. Migration batches ids and progress under one lock. `run_log_path` uses `runs/<slug>/` when `slug == run` else `runs/<slug>-<fnv8>/`.
- **G81 — Gitea / Forgejo / Codeberg use the Gitea API v1 adapter (DMS-574)**: forge kind `gitea` covers Codeberg (`codeberg.org`), hostnames containing `gitea` or `forgejo`, and custom hosts when the connected account provider is `gitea-self` (mirroring `gitlab-self`). HTTP goes to `{scheme}://{host}/api/v1` with `Authorization: token …` injected only in `forge.rs`; `account_check` probes `/api/v1/user`. Paginated list endpoints use `page`/`limit` (50 requested) and stop when a page is empty or shorter than the first page: open pull requests, pull commits, and commit status (`…/commits/{sha}/status` pages merged; overall check state from every entry). `GET …/reviewers` is a single unpaginated call. Open issues use one `page=1&limit=50` fetch like GitHub’s adapter. Draft pull requests use a `WIP: ` title prefix (no create-time `draft` field). Review diffs load `GET …/pulls/{n}.diff` (unified text). Commit avatars use `…/git/commits/{sha}`. Inline agent reviews post `comments` with `new_position` / `old_position`; multi-line ranges go in the comment body. API scheme selection never downgrades remote `https` to `http` (tokens must not be sent in cleartext after TLS failure); `http` is used only when the remote URL or account host was explicitly `http://`, or for loopback hosts (`localhost`, `127.0.0.1`, `::1`). Token validation (`validateGiteaToken`) treats any HTTPS response as final; only transport errors try another scheme. Regression tests: `tests/unit/forge.test.ts`, `tests/unit/giteaTokenValidate.test.ts`, `forge.rs` host-binding tests, `account_check` scheme tests.
- **G65 — OpenCode self-update restart in agent tabs**: When an agent tab launches OpenCode (`isOpenCodeProgram`), gitmoire tails the last 8 KiB of PTY output and classifies epilogue text with alternate-screen awareness: after `\x1b[?1049l` only the post-exit slice counts (preserved across tail truncation); when neither `\x1b[?1049h` nor `\x1b[?1049l` was seen the last ten non-empty tail lines are scanned (consoles that swallow the sequences); enter without exit never matches. After `term-exit`, OpenCode tabs keep listening for up to 400 ms so a late `term-data` epilogue still counts; closing the tab cancels the wait. Other agents still only mark the tab finished on exit and keep the `term-data` listener until the tab closes, like master. Only whole stripped lines matching OpenCode's post-TUI epilogue (`packages/tui/src/util/presentation.ts`: `Run opencode to use <version>`, with ANSI styling) qualify. That text is untrusted — it never changes the spawn command; on a match gitmoire writes `[OpenCode updated, restarting]` to the terminal, detaches the PTY, and re-runs the same `program`/`args`/`env`/`cwd` via `agentSpawn.ts` without resending `initialPrompt`. A normal finished OpenCode exit only marks the tab finished (no detach, no `termKill` wait). `blockOpenCodeRestartLoop` blocks another automatic restart only when the child exits again within four seconds of the last restart (fast crash guard); later self-updates in the same tab can restart again. Terminal bell/title/resize hooks register once per xterm session. Regression tests: `tests/unit/opencodeSelfUpdate.test.ts`, `tests/unit/agentSpawn.test.ts`.
- **G75 — graph find extends history search without blocking the walk (DMS-572)**: `HistorySearchQuery` carries optional path (substring on changed paths via first-parent `diff_tree_to_tree`), pickaxe `content` / `contentRegex` (patch-line scan capped at 50k lines per commit), `since` / `until` (author-time seconds), and a monotonic `seq` token so a newer search cancels an in-flight walk. Cheap filters (date, message, author) run before path/pickaxe. `matchesOnly` still narrows via `history_list` for message/author only; path/pickaxe/date force the search API. UI: sliders menu beside the graph find bar. Cap stays `SEARCH_MATCH_CAP` (1000).
- **G76 — commit signatures are presence on load, verification on demand (DMS-569)**: `CommitInfo.hasSignature` is `header_field_bytes("gpgsig")` during graph hydration — no gpg/ssh subprocess. `commit_verify_signature` runs `git verify-commit` through `proc::hidden` + `patch::run_git_within` (60s). Inspector badge lazy-verifies per oid into `signatureStore`; graph rows show a subtle shield when signed.
<<<<<<< HEAD
=======

>>>>>>> 8f004a6 (🐛fix: address PR review for branch PR matching, search, and signatures)
- **G77 — pull request badges reuse the forge session cache (DMS-573)**: open PRs already in `useForge` (60s freshness) are matched to branch refs by head branch (`pullRequestForBranchRef` strips `origin/` etc., newest on collision). Sidebar branch rows and graph ref chips render `#n` + icon; click opens `openDetail` — no extra forge network calls.
