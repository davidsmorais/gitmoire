# Gitmoire for Herdr

Two Herdr layouts and three mods that bring gitmoire's commit graph, agents
sidebar, and dark-magic look into Herdr.

![Gitmoire layout](layouts/gitmoire.svg) ![Gitmoire Graph layout](layouts/gitmoire-graph.svg)

Both layouts run on the bundled `themes/dark-magic.json` theme (gitmoire's
dark tokens: deep-navy surfaces, brand purple `#8b15f9`, mapped status
colors), which the installer copies into the Herdr home like a mod.

- **`gitmoire` layout** — the default agents layout: spaces, files, and
  agents in the left sidebar; tabs on top; the active tab's terminals in the
  middle; and a right-hand panel (420px, resizable) whose stack opens on the
  **commit graph**, with Changes beside it.
- **`gitmoire-graph` layout** — the graph-first layout: spaces/files/agents
  sidebar at the left, a **Changes sidebar** (resizable, `ctrl-shift-g`
  toggles it) between the sidebar and the graph, the commit graph as the
  main surface, and the active tab's terminals at the right.
- **`gitmoire-graph` mod** — gitmoire's graph UI in Herdr: JetBrains Mono
  throughout, fixed refs column with Badge-style chips (solid green
  checked-out branch, lane-tinted local/remote pairs, primary tags, +n
  overflow), corner-radius lane rails with a colour tail band, column
  headers, and the changes column + gutter are **drag-resizable** (double-
  click a handle to reset; widths persist). Nodes are per-author identicon
  photos (stable per email); merge commits are hollow with a merge icon.
  The header shows the repo's gitmoire logo (matched from gitmoire's config,
  see below), branch chip, commit count, All/Current scope, Fetch/Refresh,
  and a purple **Open in gitmoire** button (`gitmo open <repo>`, falling back
  to `gitmoire`). Click a commit for details and changed files; right-click
  for copy/checkout/create-branch/revert (confirmed dialogs). A faded
  gitmoire logo watermarks the list. Layouts pass `density: "panel"` (mini
  columns) or `"full"` (five columns) via block props.
- **`gitmoire-spaces` mod** — a clone of Herdr's shipped spaces mod (same
  git branch/ahead-behind tails, machine grouping, rail mode, drag reorder)
  restyled for gitmoire: mono font, `SPACES` section header, primary-bar
  active row, and the repo's gitmoire logo in place of the letter tile when
  one is configured.
- **`gitmoire-agents` mod** — the sidebar agents list: priority sections
  (Needs you / Working / Done / Idle), sub-agent trees, click-to-focus, and
  two collapsible sections below — **Previous** (the last agent sessions on
  the current repo, tracked by the mod and persisted across restarts; click
  to start the same client again in that repo) and **Installed** (Herdr's
  known agents; click an installed one to start it in the current repo).
  Avatars are dark-magic wizards following gitmoire's own rule: known
  clients (claude, codex, gemini, opencode, antigravity, cursor) wear the
  wizard gitmoire seeds for that client (`seededWizardAvatar(id, color)`,
  hat/cape in the client colour); unknown clients get varied wizards seeded
  per session. Rows show the repo's gitmoire logo when configured.

Both layouts also use Herdr's shipped `tabs`, `pane`, `changes`, and
`files` mods.

Keys (merged into your `keys.json` by the installer):

- `ctrl-shift-g` toggles the side panel (`panel` in `gitmoire`,
  `changes-panel` in `gitmoire-graph`).

## Repo logos from gitmoire's config

gitmoire stores per-repo logos in its app-config `projects.json` (often
several MB — too big for a mod to read). gitmoire therefore exports decoded
logo files plus a small index (`repo-logos.json`, `repo-logos/<hash>.<ext>`)
next to it, refreshed whenever the projects list loads or a logo changes.
The graph and sidebar mods read that index and match it against the opened
repo (normalized path), so the same logo shows in Herdr as in gitmoire.

## Install

From a gitmoire checkout, with gitmoire's CLI on PATH:

```sh
gitmoire add layout ./herdr --layout gitmoire --yes
gitmoire add layout ./herdr --layout gitmoire-graph --yes --force
```

The second run needs `--force`: the installer records one layout per source
repository, so installing a second layout from the same folder is treated as
a reinstall. (`--dry-run` prints the audit and plan first.)

Or install by hand: copy `layouts/gitmoire*.json` into `layouts/`,
`themes/dark-magic.json` into `themes/`, each `mods/gitmoire-*/` folder into
`mods/`, merge `keys.json`, then run `herdr-app check` on each mod and
`herdr-app do layout.switch '{"name":"gitmoire"}'`. Cycle back with
`ctrl-shift-l`; deleting the copied files removes the layouts.

Inside gitmoire itself, once the layouts are in the Herdr home they appear
in the Agents view's Herdr layout picker and render natively — the graph
panel becomes gitmoire's compact history graph, the agents block becomes
the Agents sidebar list, and the changes/files blocks become gitmoire's
working-changes and file-preview surfaces.

## Assets and what the mods run

`mods/gitmoire-graph/icons/` holds the gitmoire logo (from design-system
`Logo`), 16 varied wizard avatars, 6 per-client wizards, and 32 author
identicons — all generated by `tools/generate-mod-assets.mjs` (rerun after
logo/avatar changes; it uses the `dark-magic-avatars` package).

The installer audit for this pack: `git` (read-only log/status/diff with
`--no-optional-locks`, `git fetch --all`, and checkout/create-branch/revert
only behind confirm dialogs; `git rev-parse` for repo roots in the sidebar)
and `gitmo`/`gitmoire open` from the Open button. No network calls from mod
JavaScript, no credentials, no writes outside the repository being shown
(the graph persists column widths and the agents mod its Previous list in
Herdr's shared mod state).
