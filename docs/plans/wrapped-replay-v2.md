# Wrapped & Replay v2: battle plan

Status: draft, waiting on answers to the open questions at the end.

## What exists today (the ground we build on)

| Area | Where | Notes |
|---|---|---|
| Stats index | `src-tauri/src/core/stats.rs` | SQLite per repo: `commits(oid, name, email, ts, tz, parents, adds, dels, files)` + `commit_files`. `files` per commit is **already indexed**, so "biggest by files" needs no reindex. |
| Repo stats | `repo_stats()` | Returns `contributors` (grouped by **raw email**, not aliases), `hotspots`, `biggestCommit` (lines only, single). |
| Milestones | `history()` | first commit, 100/1k/10k commits, biggest commit, longest gap, tags (truncated to `TAG_LIMIT`), repo age. Good source for replay records. |
| User stats | `user_stats()` | Filters by a set of emails (identity + `statsAliases`). |
| Wrapped cards | `src/features/stats/wrapped.ts` → `buildWrappedCards` | Pure builder → `StatsCard[]` rendered by `renderStatsCard` (canvas) in `ShareCardDialog`. |
| Replay | `ReplayDialog.tsx`, `draw.ts`, `drawSlide.ts`, `slides.ts` | Canvas per frame via Remotion; graph phase then up to 3 stat slides (`MAX_SLIDES`). |
| Global scope | `useGlobalCandidates` + `GlobalScopePicker` | Candidates = current repo + recents. **Worktrees leak in** (only grouped via `worktreeMainPaths`, never excluded). |
| Avatars | `src/components/Avatar.tsx`, `features/forge/avatars.ts`, `packages/dark-magic-avatars` | DOM avatar with Gravatar/forge lookup + initials fallback; wizard avatar package can render deterministically from a seed. |

## Phase 0 — Worktrees out of global scope (small, ship first)

- `useGlobalCandidates`: drop any path that is a known worktree (`worktreeTabs` / `worktreeMainPaths` keys, plus `repo.isWorktree` for the open one); map it to its main repo path instead so the main repo still shows up once.
- `GlobalScopePicker`: no worktree checkboxes; group chips computed from the filtered list.
- `scopedPaths` sanitises persisted `selected` so an old saved selection containing a worktree is ignored.
- Why it matters beyond UI: worktrees share history with the main repo, so today they **double-count commits** in global Wrapped/Replay.
- Tests: `tests/unit` for candidate filtering + persisted-selection cleanup.

## Phase 1 — Data layer (Rust + core types)

All new numbers come from the existing index plus cheap git walks; one new `RepoStats` shape, added fields are optional so old callers keep working.

1. **Author-aware queries.** Add `authors: Option<Vec<String>>` (emails, alias-expanded) to `StatsQuery`; `FILTER` gains `AND (?4 IS NULL OR c.email IN (...))`. Every repo stat (activity, hotspots, languages, biggest) then works per author for free.
2. **Contributors merged by identity.** Collapse contributors through `statsAliases` (same person, many emails) on the TS side; rank by commits *and* by lines (`additions + deletions`) — two sorted lists from one array.
3. **Biggest commits, plural.** Replace single `biggestCommit` with `biggestCommits: { byLines: BigCommit[], byFiles: BigCommit[] }` (top 3 each) where `BigCommit = { oid, summary, author, email, lines, files, ts }`. Keep `biggestCommit` as a derived alias for back-compat. Summary needs to be read from git (`find_commit`) for just these 6 oids.
4. **Releases.** New `releases(repo)`: sort tags by commit time, for each consecutive pair count `rev-list prev..tag` (git2 revwalk with hide). Biggest release = max commits; also expose lines changed in that span via the index. Lift the `TAG_LIMIT` truncation for this calculation (cap walks at e.g. 200 tags).
5. **Records bundle** (`repo_records()`), one IPC call used by both Replay and Wrapped:
   - top maintainer (by commits, and by lines if different person)
   - first commit (who, when, message)
   - biggest release (tag, commits, span in days)
   - biggest commit by lines / by files
   - + the extra stats chosen below
6. TS mirrors in `packages/core/src/stats/types.ts`, IPC wiring in `src/core/ipc`, demo-mode fixtures in `src/core/demo.ts`.

## Phase 2 — Author filter UI (Wrapped + Replay)

- New `AuthorFilter` component (popover with avatar + name + commit count, multi-select, "Everyone" default). Lives next to the range control in `ShareCardDialog` and `ReplayDialog`; state shared via a small zustand store keyed by repo path so it survives reopening.
- Wrapped with one author selected → cards read as that person ("Ana's year in <repo>").
- Wrapped/Replay with everyone and **>1 author** → adds the "Top maintainers" card: two ranked lists, by commits and by lines.
- Replay with an author filter → graph still shows full history (context), but the author's commits are highlighted and others dimmed; records are computed for the filtered author.

## Phase 3 — Identity on cards and replay (name + avatar)

- Resolve one `{ name, avatarImage }` per subject: selected author, or "you" (git `user.name` + identity email) in personal mode.
- Canvas needs a loaded `HTMLImageElement` that won't taint export: load with `crossOrigin = 'anonymous'`, fall back to a generated avatar (see question 1) when the remote image fails or CORS blocks it.
- `StatsCard` gains `identity?: { name: string; avatar: HTMLImageElement | null }`; `renderStatsCard` draws it in the header (avatar circle + name), `drawSlide` and the replay title card do the same.
- Top-maintainers rows get small avatars (`StatsCardRow.avatar`).
- Privacy: `hideEmails` already exists; add `hideIdentity` toggle (drops name/avatar → initials-free generic mark) so a private Wrapped stays private.

## Phase 4 — Replay: record captions over the graph

- New `drawRecords(ctx, input, progress)` in `draw.ts`, called from `drawGraphFrame`.
- Records are scheduled across the graph phase: N records → N equal windows; each caption fades in (~0.4s), holds, fades out, never overlapping. Records tied to a moment (first commit, biggest release, biggest commit) are timed to appear **when that commit is revealed** on the graph and pulse that node; timeless ones (top maintainer, totals) fill the gaps.
- Layout: lower-third with eyebrow label ("TOP MAINTAINER"), big value, small detail + avatar where there is a person. Scales with the existing `s` factor so 720p/1080p/square/portrait all work.
- Toggle in the dialog: "Show records during replay" (default on), alongside the existing "End with stats cards".
- Export (GIF/MP4) gets it for free since it renders the same frames.

## Phase 5 — Wrapped: new cards

- **Top maintainers** card (repo mode, >1 author): tiles = #1 by commits, #1 by lines, contributor count; section = top 5 with avatars.
- **Biggest commits** card: tiles = biggest by lines, biggest by files; section = top 3 of each with summary text (respects `hideFiles` for summaries? — summaries can leak file names; tie to `hideFiles`).
- **Release** tile on the overview or work card: biggest release.
- Extra stat cards picked below.
- `STATS_CARD_LIMIT` (5) and replay `MAX_SLIDES` (3) will be exceeded → ordering + caps decided per mode.

## Extra stat candidates

Replay records (pick 3–5):
- **Repo age** — "3 years, 4 months from first commit to today"
- **Busiest day ever** — date + commit count
- **Longest streak** — consecutive active days
- **Longest quiet gap** — already a milestone
- **Most-touched file** — hotspot #1
- **Contributors** — total people, and newcomers this range
- **Night owl / early bird** — share of commits 22:00–05:00 author-local

Wrapped cards (pick 3–5):
- **Bus factor** — fewest authors covering 50% of commits
- **Net lines** — added vs deleted, "you deleted more than you wrote" moments
- **Newcomers** — authors whose first commit falls in range
- **Weekend / night share** — % of commits on weekends / late night
- **Solo files** — files only one person ever touched (already have `singleAuthorFiles`)
- **Busiest month** — month with most commits
- **Avg commit size** — median lines per commit

## Testing

- Rust unit tests in `stats.rs` for author filter, top-N by files, release counting (fixture repo with tags).
- `tests/unit/wrapped.test.ts`: new cards appear only when conditions hold (>1 author, tags present, etc.).
- `tests/unit/replay.test.ts`: record scheduling (no overlap, moment-tied timing).
- `tests/e2e/wrapped.spec.ts` / `replay.spec.ts`: author filter + worktree absence, in demo mode.

## Order of work

1. Phase 0 (worktrees) — independent, smallest.
2. Phase 1 (data) — unblocks everything else.
3. Phases 2 & 3 in parallel (filter UI, identity rendering).
4. Phases 4 & 5 in parallel (replay captions, wrapped cards).
5. Tests + changelog entry.

## Decisions (answered 2026-12-09)

- **Avatars:** forge (GitHub/GitLab) or Gravatar photo when reachable and CORS-clean; otherwise the deterministic Dark Magic wizard avatar seeded by email. Never blocks rendering: draw the wizard first, swap in the photo if it loads in time.
- **Author filter:** single-repo mode only. Global mode stays "you" (identity + aliases), with worktrees excluded.
- **Replay records:** all candidates in. That is 12 captions (4 core + 8 extra), too many for a 10s replay, so the count scales with length by priority:
  - 10s → 4 (top maintainer, first commit, biggest release, biggest commit)
  - 20s → 7 (+ repo age, busiest day, longest streak)
  - 30s → 10 (+ quiet gap, most-touched file, contributors)
  - 60s → all 12 (+ night owl %, newcomers)
  - Records with no data (no tags, single author, etc.) are skipped and the next one moves up.
- **Wrapped stats:** all candidates in, grouped so the card count stays sane:
  - *Team* card (repo mode, >1 author): top maintainers by commits and lines, bus factor, newcomers, contributors.
  - *Craft* card: biggest commits by lines and files, net lines, avg commit size, solo files.
  - *Rhythm* tiles folded into the overview: busiest month, weekend share, night share (replacing nothing, overview grows to 6 tiles).
  - `STATS_CARD_LIMIT` raised from 5 to 7; replay end slides stay capped at 3 (overview, team, craft).
