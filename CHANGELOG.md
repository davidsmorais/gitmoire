# Changelog

All notable changes to gitmoire are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]


### Enhancements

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
  matrix. Battle plans DMS-009 and DMS-010 signed off complete, docs and the
  knowledge graph refreshed.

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
- Upgraded internal systems for cutting-edge performance: harness dashboard
  regenerated, spell manifest re-sorted, MCP config consolidated, agent
  definitions synced across editors. No user-facing behavior change.

## [0.14.0] — 2026-09-13

The fork workflow release. Fast-forward from the branch menu, every remote fetched
on each tab switch, the repository page one click away, and the AI provider in the
status bar. Two testers filed six issues in two days and every one of them shaped
this version, including a blame crash on uncommitted edits and hunk staging that
only worked on the first hunk.

### Added
- **Fast-forward from the branch menu.** Right-clicking a branch in the sidebar or a
  branch chip in the graph now offers "Fast-forward current to this" next to "Merge
  into current". It is enabled only when the current branch is strictly behind, so
  syncing a fork's `main` with `upstream/main` is one click and leaves no merge
  commit. "Merge into current" keeps recording a merge commit. (#20)
- **AI provider in the status bar.** A chip next to the zoom control names the AI
  provider in use, Gemini, Claude Code, Ollama and so on, with its icon green when
  the last Test connection passed, red when it failed and plain when it has not been
  tested since the settings changed. Nothing is polled; only Test connection writes
  the result. With no provider set up it reads "Set up AI", and clicking it opens
  the AI settings either way. (#23)
- **Open the repository in the browser.** Right-click a remote in the sidebar for
  "Open in browser", or run "Open repository in browser" from the palette, and the
  repository page on GitHub, GitLab, Bitbucket or a self-hosted forge opens in your
  browser. Each remote opens its own page, so a fork's `origin` and `upstream` are
  both one click away. Bitbucket Server paths map to their browse page; a remote
  with a local path has nothing to open and the entry stays disabled. (#24)
- **Avatars from your connected account.** When Gravatar has nothing for an author,
  the graph, commit view, file history and blame ask the repository's forge instead:
  GitHub and Bitbucket by the commit, GitLab (self-hosted included) by the author
  email. Needs a connected account for that host and the Pull requests setting on;
  one request per author, cached for the session.

### Changed
- **Fetch reaches every remote.** Auto fetch, the toolbar Fetch and the palette's
  fetch now walk all remotes instead of the first one, so a fork sees `upstream`
  move without a manual fetch. (#18)
- **Zed and Flatpak editors are detected on Linux.** Zed's `zeditor` package name
  and the Flatpak exports of Zed, VS Code, Sublime Text, GNOME Builder and Kate are
  recognised by the External editor picker. (#18)
- **Editors are found in their default install folders.** On Windows the External
  editor picker looks in the usual install locations of VS Code, Cursor, Windsurf,
  Sublime Text and the JetBrains Toolbox scripts even when their launcher is not
  on PATH; macOS and Linux add the JetBrains Toolbox scripts folder.

### Fixed
- **Blame no longer crashes on a file with uncommitted changes.** Blaming the working
  copy of a tracked file you had edited aborted the whole app: libgit2 splits a
  committed block around your edit and leaves the split halves without a signature,
  which the engine then dereferenced. Authors now come from the commit itself. (#21)
- **Blame knows when there is nothing to blame.** An untracked or newly staged file
  has no commits, so the Blame entry in the file menu and the diff header's Blame
  button are disabled with a hint instead of erroring, and the engine says so plainly
  for a path missing from a commit. (#21)
- **Stage hunk works on every hunk, not only the first.** Staging or unstaging a
  later hunk in a file with several changes failed with "hunk did not apply": the
  isolated hunk kept line numbers from the full diff that libgit2 could not match.
  The hunk is now anchored on the lines the index actually has. (#22)
- **Remote branch tooltips say what double-click does.** A remote branch row or
  chip used to promise "double-click to checkout"; it now says the local branch is
  checked out from it and fast-forwarded when it is behind, which is what happens.
  (#20)
- **Switching tabs fetches again.** The fetch that runs when you open or switch to a
  repository tab fired before the repository's remotes were loaded, found none and
  gave up until the next auto fetch interval. It now waits for the remote list, so
  the status bar's "Fetched just now" is true right after a tab switch. (#20)
- The commit and working copy file menus said "Show in Finder" on Linux and
  Windows; they say "Show in file manager" there. (#18)
- On Windows the command line tool installed into a folder that was never on PATH,
  so `gitmo` could not be found. Install now adds that folder to the user PATH and
  uninstall removes it. On macOS, when the install falls back to `~/.local/bin`,
  the Settings card says how to put it on PATH.

## [0.13.0] — 2026-09-12

The terminal and editor release. `gitmo` opens or clones a repository from the shell,
your editor opens from gitmoire, blame joins file history with a commit list to
travel through, and pull finally follows your rebase setting. Two community reports
and one pull request shaped it.

### Added
- **Open or clone a repository from the terminal.** Settings → Git (or the command
  palette) installs an `gitmoire` command with a short `gitmo` alias. `gitmo` and
  `gitmo open [path]` open a local folder; `gitmo clone [-b branch] <url>` opens the
  clone dialog with the URL, folder and branch filled in. `gitmo --help` lists the
  commands.
- **Blame.** File history now has a Diff / Blame toggle. Pick a commit on the left
  and the blame pane shows the file as it was then, every line with who changed it,
  when, and in which commit; a "Working copy" row at the top blames the file on
  disk with uncommitted lines marked. Open it from the diff header, from a file's
  right-click menu in the working copy or a commit, or from the palette with
  "Blame…". Hover a line to light up every line from the same commit, click the
  author to jump to that commit in the graph, and right-click to blame the file at
  that commit or just before it.
- **Open in your editor.** Settings → Git lists the editors installed on your
  machine (VS Code, Cursor, Zed, Sublime Text, the JetBrains IDEs, Xcode, GNOME
  Builder and more). The toolbar gets an "Open in <editor>" button whose menu
  offers every detected editor, the palette has "Open repository in <editor>",
  and file rows in the working copy and the commit view open a single file.
- **Pull with rebase.** Pull now follows `pull.rebase` from your git config, so a
  `rebase = true` setup gets a linear history like it does in the terminal. The
  Pull button has a menu to pick merge or rebase for one pull, and the palette
  has "Pull with rebase".
- **The status bar says when the repository was last fetched.** Switching to a
  tab already fetched its remote, but nothing showed it. "Fetched 2m ago" now sits
  next to the branch, and hovering it tells you the exact time and how often the
  auto fetch runs.
- **Right-click on a commit's files.** Files in the commit view now have the same
  menu as the working copy: edit, file history, open in an external app, show in
  Finder, copy the relative or the absolute path. Stash files keep their Apply
  entries at the top.
- **Crowded ref columns expand on hover.** When a commit carries more refs than fit
  next to it, hovering its chips (or clicking the `+n` badge) stacks every branch and
  tag in place, one per line, as real chips: double-click to check out, right-click
  for the same menu a visible chip gets. That menu also offers "Reset … to this…" on
  a remote chip whose local branch has drifted ahead, so a folded origin ref can be
  reset from there.
- **Pull requests are checked for tool-generated commit trailers.** A CI job fails
  when a commit carries `Co-authored-by` lines from coding tools or a "Generated
  with" footer, and the contributing guide says so.

### Security
- react-router-dom 6.30.6, fixing an open redirect in `<Link>` and `useNavigate`.

### Fixed
- **The checked-out branch is always the visible chip.** When several local
  branches sit on the HEAD commit, the graph used to show whichever came first and
  gave it the tick, so the branch you were actually on could hide behind `+1` while
  its neighbour looked checked out. The current branch now sorts first and is the
  only one marked.
- **↑/↓ in the working copy list now move the diff.** After clicking a changed
  file, the arrow keys only moved the highlight and the diff stayed on the file you
  clicked. They now open the previous or next file, like the commit file list.
- **Cloning from inside a repository opens the clone.** The Clone entry in the
  repository switcher used to finish with a toast and leave you in the repository
  you started from. The new one now opens in its own tab.
- **Pushing a branch that is already up to date no longer pushes.** The toolbar
  Push, ⌘P and the branch menu used to send the push anyway and toast "Pushed
  <branch>", so hosts that react to every receive-pack started CI for nothing.
  When the tip matches the remote-tracking branch gitmoire now says the branch
  is already up to date and never contacts the remote, like `git push` (#17).

## [0.12.0] — 2026-09-10

The find and fix release. Searching the graph now finds instead of filters, so
the lanes stay put while you step through matches by message, hash or author. The
conflict resolver was rebuilt around how people actually use it: predictable pick
order, a keyboard, one file flowing into the next, and nothing lost to a stray
Escape. A branch tip pushes from its own menu, a file's history opens the whole
commit, and the first community reports are fixed: Linux tokens survive a restart,
reconnecting an account works, and the panels stop where they should when dragged.

### Changed
- **Conflict resolver, reworked around how people actually use it.** Picked lines
  now land in the result in file order (all of A, then all of B) no matter which
  you clicked first. A conflict's side checkbox shows a dash while only some of its
  lines are taken, each conflict header says "resolved" or "edited by hand", and
  unresolved blocks in the result carry a small "Conflict n · unresolved" tag so a
  dimmed preview is never mistaken for a choice. The split between the two sides
  and the result is draggable. The keyboard works: ↑/↓ move between conflicts, A
  and B take a whole side for the current one, ⌘⏎ marks the file resolved, Escape
  closes. Marking a file resolved opens the next conflicted file by itself (a file
  switcher in the header lets you jump around), and the last one tells you how to
  finish the merge, rebase or cherry-pick. Hovering "current" and "incoming"
  explains which side is which, including the swapped meaning during a rebase.

- **Search finds, it no longer filters.** Typing in the commit search keeps the
  graph exactly as it is and jumps to the first match. A "n of m" control next to
  the box steps through the matches (Enter and ↓ forward, Shift+Enter and ↑ back),
  every match carries a thin marker on its left edge, the active one glows, and
  Escape clears the search. Hashes, prefixes and message text all go through the
  same search, so "Commit not found" is now simply "No matches". Clicking another
  commit keeps the search so you can carry on stepping. The author box works the
  same way, alone or together with the text, so the graph never collapses into a
  flat list any more.
- **Push from the graph.** Right-clicking the tip commit of a local branch offers
  "Push <branch>" with the ahead count, using the branch's upstream remote. The
  branch chip's own Push entry now goes through the same flow, so a repo-bound
  profile is applied first, as it is from the toolbar.

- **Open the whole commit from a file's history.** Each row in the file history
  panel has an open-commit button on hover, a right-click menu, and responds to
  double-click: the panel closes and the graph jumps to that commit with all of its
  files in the inspector. (#9)

### Fixed
- **Linux: tokens now live in the desktop Secret Service** (GNOME Keyring, KWallet)
  instead of the kernel keyring, which forgot them between sessions. Accounts whose
  token is gone are flagged "Token missing from the keychain" with a Reconnect
  button as soon as the check runs, and pull request loading says the token is
  missing rather than claiming no account is connected. Building on Linux now needs
  `libdbus-1-dev`. (#7)
- "Reconnect with a new token…" on an account did nothing when the account form was
  hidden. It now opens the form prefilled with the provider, host and username and
  puts the cursor in the token field. (#8)
- Closing the conflict resolver, switching files or pressing Escape with picks or
  hand edits in progress used to drop them silently. It now asks first, and the
  hand-written whole-file result can no longer be discarded with one stray click.
- ⌘⏎ and ⌘Z inside the conflict resolver reached the commit box and repo undo
  underneath it.
- The inspector could be dragged past its minimum width until it vanished, with no way
  to bring it back short of switching repositories. It now stops at its minimum; only
  file history still folds it away, and it returns at the width it had.
- Dragging the sidebar shut and then back open in the same gesture left an empty
  column where the sidebar should be until the toggle button was pressed.

## [0.11.0] — 2026-09-07

The working-copy release. Stashes become first-class: stash only the files you
pick, see every stash as its own row in the graph, and apply single files back
without popping the whole thing. The working copy learns multi-select, discard
for staged files and a path filter, the diff follows your editor as you type,
and the keyboard carries you from the graph into a commit's files and back.
The branch you stand on is unmistakable in the sidebar and the graph, a stale
local branch fast-forwards when you check out its remote, and the sidebar no
longer starts hidden after a relaunch.

### Added
- **Filter files by path.** A search icon in the inspector header opens a filter
  box above the working copy lists or a commit's file list. Type part of a path
  (several words narrow it further, case does not matter) and only matching
  files stay, with an "n of m" count in each header. Escape clears it, then
  closes it. The box takes focus only when you open it, never when the panel
  redraws, so the graph keeps its arrow keys. (#5)
- **File history from the diff.** The diff header carries a history button, so the
  file you are reading is one click away from every commit that touched it — no
  detour through the file's menu or the command palette.
- **Reset a branch to its remote in one click.** When a local branch and its
  remote have drifted apart, their chips sit on different commits in the graph.
  Double-clicking the remote one now asks whether to move the local branch onto it with
  a hard reset — naming the commits that would be lost — or cancel. A branch that
  is not checked out is checked out first, and both steps can be undone. The
  prompt only appears when the local branch has commits of its own; a branch
  that is merely behind is checked out and fast-forwarded instead.
- **Stash selected files.** Right-click a file in the working copy and pick
  "Stash this file…", or shift-click / ⌘-click several files and stash, stage,
  unstage or discard them together from the same menu. The dialog lists the
  files and everything else stays in place. Works for staged, unstaged and
  untracked files, and the stash holds exactly those files even when other
  files are staged. Popping a stash also works while other changes are staged.
- **Restore single files from a stash.** Click a stash in the sidebar and its
  files appear in the inspector, untracked ones included. Tick the files you
  want (shift-click for a range, or Select all) and apply them together, or
  right-click a single file and apply just that one. The stash itself stays put, so the
  rest is still there when you need it.
- **Discard staged files too.** Staged rows now carry the same hover discard
  button as unstaged ones, and the row menu and the multi-select menu offer it
  as well. Each list header keeps its primary action and a quiet trash icon
  for "Discard all", which asks before touching anything. Discarding a staged file puts
  it back to the last commit, index and working copy alike; a newly added file
  is removed.
- **Stashes in the graph.** Each stash now appears as its own row next to the
  commit it was taken from, with an archive icon in place of the avatar and a
  dashed chip carrying its message. Click the row to see the stashed files,
  right-click the row or the chip to apply, pop or drop it.
- **Keyboard flow from graph to diff.** With a commit selected, → opens its
  first file in the diff view and moves focus to the file list, ↑/↓ step through
  the files, and ← closes the diff and puts you back on the same commit in the
  graph. The working copy list answers the same keys.
- **Lane color band is optional.** The Graph display menu gets a "Lane color
  band" switch, on by default, for anyone who prefers a plainer graph.
- **Pop from the toolbar.** A pop button sits beside the stash button. Its
  tooltip names the latest stash and one click restores it. The command palette
  gets the same "Pop latest stash" entry.

### Changed
- The lane-colored band behind each commit avatar now ends on a soft rounded
  edge instead of fading into nothing.
- The branch you are standing on is now unmistakable: the sidebar row carries the
  accent tint, a gold bar on its left edge and a bolder name, and its chip in the
  graph is filled solid instead of tinted like every other branch — no more
  hunting for the tick.
- **Checking out a remote branch brings your local branch up to date.** When a
  local branch of the same name already exists and is simply behind the remote,
  checkout now fast-forwards it to the remote's commit (and sets the upstream if
  it was missing) instead of silently switching to the stale local branch. A
  local branch with its own commits is left alone, as before.

### Fixed
- The file summary above a commit's file list stays on one line, as colored
  marks with counts, instead of wrapping when a commit touches files in every
  way at once.
- **The sidebar no longer starts hidden after a relaunch.** Quitting with a diff
  open saved the folded sidebar layout, and on the next launch that layout was
  mistaken for you closing the sidebar. It now reopens as you left it, and only a
  real drag on the divider counts as closing it.
- **The diff view follows your editor.** Editing a file that is open in the diff
  view (or staging a second hunk of it) now refreshes the diff in place as soon
  as the change lands on disk. Before, the diff only reloaded when the file's
  status kind changed, so you had to open another file and come back.

## [0.10.0] — 2026-09-05

The parallel-work release. Worktrees arrive as a first-class feature, so two
branches can live in two folders with their own graph, working copy and
terminal, and an AI agent can work in one while you keep going in the other.
Around it, a long polish pass: a calmer conflict resolver with line numbers
and in-place editing, an accordion sidebar with real empty states, graph
display options, a redesigned Settings, a commit box with summary and
description, and a welcome page that behaves like the rest of the app.

### Added
- **Worktrees.** A Worktrees section in the sidebar lists every working tree of
  the repository, main first, with its branch, an uncommitted-changes dot, a
  lock mark and a warning when the folder is gone. Click a row to open that
  worktree as its own tab. "New worktree…" (sidebar, command palette, a branch's
  "Open in new worktree…" or a commit's "New worktree from here…") creates a
  sibling folder named `<repo>-<branch>` on a new or existing branch and opens
  it. Removing confirms first, refuses a dirty folder unless you opt into
  deleting the changes, and a prune action forgets entries whose folder was
  deleted outside the app. Branches checked out in another worktree carry a
  marker in the Branches list and in the graph; checking them out switches to
  that worktree instead, because git allows one folder per branch.
- **Accordion sidebar.** Open sections take the room and scroll inside
  themselves, collapsed sections stay visible as slim headers pinned above or
  below, and short sections only take the rows they need. A collapse-all
  button beside the ref filter (and a palette command) folds everything, and
  sections remember whether you left them open.
- **Sidebar empty states.** Worktrees, Tags, Stashes and Remotes show a small
  card with one line and the relevant action instead of grey text.
- **Graph display options.** A menu in the graph header toggles branches and
  tags, commit message, an author name column, hash and date, remembered
  across launches, and a slim header row names each column.
- **Line numbers in the conflict resolver.** The A pane, the B pane and the
  Result each carry a gutter. A and B count through their own version of the
  file; the Result counts the file you are about to write and follows your
  picks and edits.
- **Commit box with summary and description.** Two fields in one group, styled
  like the commit shown in the inspector: Enter moves from the summary to the
  description, Backspace in an empty description goes back, ⌘⏎ commits from
  either, and the 50/72 counter sits on the summary line. The box is
  resizable from its top edge and remembers its height. Under the hood it is
  still one message, so drafts and generated messages keep working.
- **Welcome page.** Recent repositories are rows with an icon, a home-relative
  path, the time, and a menu with Open, Reveal in Finder, Copy path and Remove.
  Moved or deleted folders are marked "folder missing" instead of failing. The
  search box has focus on arrival and the arrow keys and Enter open a
  repository. A fresh install gets an empty state with Open and Clone, and the
  version with a "Check for updates" link sits in the footer.
- Click a hash in the graph to copy it; hover a relative time for the full
  date. An empty filtered graph offers "Clear filters".

### Changed
- **Conflict resolver.** Color is an accent, not a wash: thin colored edges
  instead of tinted panes, tint only on picked lines, a slim colored bar
  instead of bold letters in the Result. Each side of a conflict has one
  checkbox on its middle line that takes the whole side; other lines show a
  plus on hover and a tick once taken. Editing the Result happens in place,
  with the caret on the line you clicked and the line numbers following. The
  header shows the file with a progress bar, the A and B headers say current
  and incoming, blocks are numbered, the conflict navigation sits in the
  Result header, and the resolver opens as a solid editor surface.
- **Conflicts in the working copy** are their own section above Changes, in
  the same style as Changes and Staged, and conflicted files no longer appear
  a second time in the Changes list.
- **Settings.** Single controls sit on their title row. Profiles are cards with
  an avatar, an "In use" badge, a Use button, a confirmed remove, and a tidy
  list of linked accounts with a switch per account; adding a profile is a
  labeled form. Accounts are readable cards with a menu and a labeled connect
  form behind an "Add account" button; the credential-helper switch has its own
  row. The AI tab reports Reachable or Not reachable beside Test connection,
  shows detected CLI agents as cards, and lays prefix rules out as a small
  table. The card, field, row and empty-state primitives are shared by every
  tab.
- **Commit details** in the inspector: the close button moved into the panel
  header, long bodies fold behind "Show full message", author, time, hash,
  parents and refs share one card with the graph's ref icons, and the file list
  uses the working copy's letter badges and plain rows. Tree view has a fold
  button in each list's own header.
- **Graph.** Ref chips show whole labels inside a fixed column and fold the
  rest behind "+n"; a HEAD chip appears only when detached. Lanes are wider
  and compress evenly on busy histories so the graph column never grows past a
  fixed width. Commit nodes have a double ring and a soft lane-colored band
  toward the message. Merge commits read one shade quieter. Jumping to a
  commit lands with a short settle animation and a gold edge.
- **Every sidebar row** answers both the hover menu button and right-click
  with the same actions, including stashes, tags, pull requests and
  submodules. Each remote's folder row carries the remote actions; the
  separate list of remotes is gone.
- File rows in the working copy and commit details keep the file name whole
  and truncate the folder path first.
- Checking out a branch that another worktree holds is refused with a message
  naming that folder, matching the git CLI.

### Fixed
- Multi-line comments in diffs are highlighted as comments all the way
  through, and a `/*` glued to a word, such as the JSX text `feature/*`, no
  longer turns the rest of a diff into a comment.
- The terminal panel follows the app theme and accent instead of a fixed navy
  background, and updates live when the theme changes.
- The inspector keeps one width when a diff folds the sidebar away.
- The commit box keeps its resized height when switching repository tabs.
- The file watcher follows a linked worktree's own HEAD and index and the
  shared refs, so a worktree tab refreshes on commits made from a terminal or
  an AI agent in that folder.

## [0.9.0] — 2026-09-02

The backport release. Cherry-picking grew up: pick one commit or a whole
selection in one motion, and let every new commit carry git's standard
"(cherry picked from commit …)" reference so scripts and teammates can trace
where a change came from — written exactly as git itself writes it.

### Added
- **Cherry-pick can record its origin** (#4) — cherry-picking from the graph
  now opens a small dialog showing the commit, and a "Reference the source
  commit" option appends git's standard
  `(cherry picked from commit …)` line to the new message, exactly as
  `git cherry-pick -x` writes it (verified byte-for-byte against the git CLI,
  including trailer-block placement for messages ending in `Signed-off-by:`
  style footers). The choice is remembered across sessions, and the dialog
  confirms the pick with Enter or a click.
- **Cherry-pick several commits at once** — select multiple commits in the
  graph and the context menu offers "Cherry-pick N commits onto current
  branch". The dialog lists every commit, applies them oldest first, and each
  one gets its own origin reference. If a commit conflicts, the run stops
  there and tells you how many were applied and how many are waiting, so you
  can resolve, commit, and pick the rest.

## [0.8.0] — 2026-09-01

The fast release. gitmoire now gets out of your way: launch lands on your
repositories in a fraction of the old splash time, half the code waits until
you actually need it, and the app stays quiet while you work in your editor.
A long list of paper cuts went with it, from text selections lost to the
right-click menu to avatars that vanished after viewing a diff, and short
commit hashes now jump straight to their commit.

### Changed
- **The app starts as soon as it is ready** — the splash screen now waits for
  the app, not a timer: launch lands on your repositories in a fraction of the
  old fixed two seconds, and with reduce motion enabled the splash is skipped
  entirely. The window's native background also matches the default theme, so
  launching no longer flashes the wrong color.
- **Half the code loads at startup** — the terminal emulator, the conflict
  resolver and the repository view now load on first use instead of at launch
  (the startup bundle dropped from 1.26 MB to 0.58 MB), and demo-mode data no
  longer ships in the desktop app at all.
- **The app stays quiet while you work elsewhere** — a file save no longer
  triggers ahead/behind computations for every tracking branch on every
  watcher tick; an open diff no longer refetches and re-renders on every tick;
  and selecting a commit ships a lightweight file list instead of the whole
  commit's diff text (the full diff loads per file, on demand).
- Typing a commit message no longer re-scans the changed-file list on every
  keystroke, the sidebar filter is debounced and capped, the command palette
  mounts at most 100 branch items, and the file history's commit list is
  virtualized.
- Graph reloads after a commit or watcher event keep the loaded pages and
  scroll position, and jumping to a commit hash fetches the target window in
  one request instead of paging sequentially.

### Fixed
- The commit actions no longer overflow a narrow working copy panel: with the
  merge-only "Abort merge" button present (or a wide "Commit N files" label),
  the Commit button was clipped at the panel edge — the action row now wraps
  onto extra lines instead.
- Searching a short commit hash (down to git's 4-character minimum, e.g. one
  copied from GitLab or GitHub) now jumps to the commit in the full graph the
  same way a full hash does, instead of switching to a filtered list. A short
  hex string that matches no commit falls back to plain text filtering, so
  searches like "added" keep working.
- Avatars no longer disappear from the graph after opening a diff and coming
  back: images restored from the browser cache could finish loading before
  their load handler attached, leaving them permanently transparent until the
  repository was reopened.
- Selected text in a diff no longer loses its highlight when the right-click
  menu opens: the selection stays visible while the menu is up and is restored
  after it closes, in the diff view and the file history view alike.
- Pressing Escape with a context menu open now closes only the menu — it used
  to also close the diff, editor or conflict view underneath it.
- Enter in confirmation dialogs now activates the confirm button instead of
  silently cancelling, and Enter submits the create tag, stash, rename branch,
  edit remote and clone dialogs (with double-submit guards).
- Switching repositories no longer shows the previous repository's branches,
  status and file lists while the new one loads; opening a repository from the
  welcome screen shows progress on the row. When a switch takes longer than a
  moment, the content area shows a themed loading overlay with the moire logo
  drawing itself and the repository's name — fast switches stay instant and
  never flash it.
- A failed history, commit, diff, file-history or file-list load now shows a
  visible error with a retry button instead of rendering as an empty state;
  a shell that fails to start writes the error into the terminal pane instead
  of leaving it blank.
- ⌘⏎ commits from anywhere, Esc closes the editor, the diff, the file history
  and the conflict resolver (which now also takes focus on open), and the
  working-copy file list is keyboard-navigable (arrows, Enter, Space).
- Reduce motion now disables all transitions and animations, including the
  splash logo draw and smooth scrolling in the diff minimap and conflict
  resolver.
- Long paths and branch names no longer push buttons out of the conflict
  resolver header, terminal bar, welcome rows and sidebar; empty sidebar
  sections say so instead of rendering a blank body; hover-only row actions
  become visible when focused with the keyboard.
- Accounts re-checks run in parallel and show an explicit "could not check"
  state instead of silently keeping the last known one, AI provider keys are
  migrated to the keyring once instead of on every launch, and checking for
  updates shows a pending toast.

## [0.7.0] — 2026-08-28

The pull request release. gitmoire now closes the loop between your local
branches and the forge they live on: open pull requests appear in the sidebar,
check out locally in one move, and new ones are created from inside the app
with reviewers attached, on GitHub, GitLab and Bitbucket Cloud alike. The
commit search also learned the move everyone expects: paste a hash and the
graph takes you straight there.

### Added
- **Pull requests in the app** — a new sidebar section lists the open pull
  requests (GitHub, GitLab, Bitbucket Cloud) for the current repository's
  remote, using the hosting account already connected in Settings →
  Authentication. Each entry shows its number, title and draft state; the row
  menu checks the pull request out locally (same-repo branches get proper
  tracking, fork PRs land on a `pr/<number>` branch via the forge's pull
  ref), opens it in the browser, or copies its URL.
- **Create pull requests without leaving gitmoire** — the status bar button,
  palette command and sidebar "+" now open an in-app dialog when a connected
  account matches the remote: pick the target branch (pre-selected from the
  forge's default branch), write or AI-generate the description, optionally
  mark it as draft, and the created pull request opens with one click.
  Without a connected account the button keeps opening the pre-filled
  browser page as before.
- **Request reviewers while creating** — the create dialog lists the
  repository's members (GitHub collaborators, GitLab project members,
  Bitbucket workspace members) in a multi-select with their avatars, and the
  chosen people are asked for review as part of creation. Your own connected
  account is left out of the list, and the member list is remembered for the
  session so reopening the dialog is instant.
- New Settings → Git toggle "Pull requests": turn it off to hide the sidebar
  section and stop fetching pull requests entirely, for people who don't use
  them. The create button then falls back to the pre-filled browser page.
- **Searching a commit hash jumps to it in the graph** — pasting a hash (7 to
  40 hex characters, short or full) into the commit search no longer filters
  the view down to that single row: the graph loads up to the commit, scrolls
  it to the center, selects it and marks it with a highlight, so the commits
  around it stay visible. Clicking any other commit clears the highlight and
  the search box, Enter re-runs the jump, and a hash that doesn't exist keeps
  the graph untouched with a small "Commit not found" note instead of
  emptying the view. Text searches still filter as before, and ⌘F focuses
  the commit search whenever no diff is open (a diff keeps its find bar).

### Fixed
- With many repository tabs open, the tab bar's horizontal scrollbar covered
  the bottom half of the tabs. The scrollbar is hidden now (the strip still
  scrolls), the mouse wheel scrolls the tabs, and the active tab scrolls
  itself into view.

### Changed
- Forge API calls run through the Rust engine, which attaches the connected
  account's token from the OS keychain — tokens never reach the webview, and
  requests are only allowed to the remote's own host (or its api subdomain).
- Repositories with several remotes talk to the right forge: the pull request
  list and create dialog follow the current branch's upstream remote (falling
  back to `origin`), instead of whichever remote happens to be listed first.
  GitHub validation errors now spell out the failing field, so "Validation
  Failed" on a branch that only exists on another remote explains itself.
- Every forge loading state shows the gitmoire mark drawing itself, matching
  the AI panels.
- A pull request list that cannot be fetched shows one short line ("Could not
  reach <host>, check your network or VPN") with click-to-retry, instead of
  dumping the raw request error into the sidebar; the full detail stays in the
  row's tooltip. Self-hosted GitLab instances served over plain http work now:
  when https fails at the transport level, read requests retry over http (the
  same way account verification already does) and the working scheme is
  remembered; writes never retry, so a merge request can't be filed twice.
- Switching repository tabs no longer flashes a loading state in the pull
  requests section: each repository's list is cached for the session, shows
  instantly on return, and refreshes quietly in the background when stale.
- Create dialog polish: Enter on the title (or ⌘Enter in the description)
  creates the pull request, an empty target branch list explains that a fetch
  is needed instead of silently disabling the button, and double-clicking a
  pull request in the sidebar checks it out — the same gesture branches use.
  Bitbucket lists are now ordered by most recently updated like the others.

## [0.6.6] — 2026-08-23

The review release. gitmoire now gives your staged changes a second pair of
eyes: one click asks your AI for a real code review, shaped by your team's
conventions, running in the background while you keep working, and stoppable
the moment you change your mind. AI answers everywhere got the same care: a
full-size reading view, proper formatting, and the gitmoire mark drawing
itself while you wait.

### Added
- **AI review before you commit** — a Review button next to Commit asks your
  configured AI to look over the staged diff and lists concrete issues (bugs,
  edge cases, missing tests) ordered by severity, in a dismissible panel above
  the commit box. Long reviews open in a full-size reading view with one
  click, and bold or code formatting in the AI's answer renders properly
  instead of showing raw markers. While the AI works, the panel shows the
  gitmoire mark drawing itself alongside rotating status notes, with a stop
  button if you change your mind. Reviews and commit explanations keep
  working in the background: click around the graph while one runs and the
  result is waiting when you come back. Explanations open in the same
  full-size reading view as reviews, and every AI action shows the gitmoire
  mark while it thinks — and every one of them can be stopped mid-flight if
  it takes too long. Works with every provider the commit
  message generator supports, including local CLI agents and Ollama. The
  review never blocks anything: it is advice, the commit stays yours.
- **Your conventions, the AI's checklist** — tell the reviewer what your team
  cares about in Settings → AI (naming rules, framework do's and don'ts, how
  strict to be) and it applies everywhere. For per-project rules, commit an
  `.gitmoire/review.md` to the repository: its content is picked up
  automatically for that repository and shared with everyone on the team,
  and project rules win over your global ones when they disagree.

### Fixed
- **Silent empty AI responses** — when an OpenAI-compatible or Ollama
  provider answered with empty content (some reasoning models leave the
  content field blank), AI features quietly produced nothing: no commit
  message appeared and the review panel showed up empty. Empty responses
  now surface as a proper error instead.

## [0.6.5] — 2026-08-23

The signing release. Commits made in gitmoire finally carry your signature:
if your git config says sign, the app signs — SSH or GPG, the same key and the
same rules as your terminal, with nothing to set up in the app. Alongside it,
the AI settings grew a real model picker and the repository switcher learned
to scroll.

### Added
- **Commit signing** — commits, amends and merge commits made in gitmoire now
  honor your existing git signing setup with no configuration inside the app:
  if `commit.gpgSign` is on, the engine signs with your SSH key
  (`gpg.format=ssh`, via `ssh-keygen -Y sign`) or GPG key (via `gpg`), reading
  `user.signingKey`, `gpg.program` and `gpg.ssh.program` exactly like git does.
  Signing failures block the commit with an error that names the actual cause
  (missing key, passphrase needs ssh-agent, gpg needs a graphical pinentry)
  instead of hanging or silently committing unsigned.

### Fixed
- **Repository switcher with many repos** — the dropdown grew past the bottom
  of the window with no way to scroll, hiding repositories and the "Open
  repository…" action. The repository list now scrolls inside the menu while
  the open/clone/profile actions stay pinned and always reachable.
- **Pick AI models from a list** — the AI settings no longer make you type
  model names from memory: a "Load models" button fetches what your API key
  (and custom base URL) can actually access — OpenAI-compatible endpoints
  including Groq, Ollama and LM Studio, plus Anthropic and Gemini — and shows
  them as a click-to-select list. The field stays editable, so custom and
  self-hosted model names keep working.

## [0.6.4] — 2026-08-21

The tidy-up release. Long file paths stop escaping their popups and start
reading properly, hovering any file shows you where it actually lives, opening a
diff gives it the full window, and the branch list finally forms a straight column
instead of nudging the checked-out branch sideways.

### Added
- **Hover a file to see its full path** — working-copy rows had no tooltip at
  all, so a path that truncated gave you no way to read the rest of it; commit
  file rows only had the plain system tooltip. Both now show the app's own
  tooltip with the complete path, placed beside the row rather than over it, so
  it never covers the file you are about to click.

### Changed
- **Opening a diff gets out of its own way** — the branch sidebar now folds away
  when you open a diff, giving the file the full width, and toggling the sidebar
  back on always closes the diff and returns you to the graph, whether the diff
  hid the sidebar or you had already hidden it yourself.
- **Confirmations show the path in its own panel** — the file path used to be
  quoted inside the sentence (and inside the "Delete …?" heading), which turned
  a deep path into a three-line title broken mid-word. Titles are short again
  and the path sits in a monospace panel below, wrapping at directory
  boundaries with the folders dimmed and the filename bright.
- **Branch names line up in the sidebar** — the checkmark on the checked-out
  branch used to sit inline and shove that one name to the right, so a branch
  folder read as a ragged list. The tick now lives in its own fixed slot at the
  left, which also lines every branch name up with the folder name above it.

### Fixed
- **Long file paths no longer bleed out of confirmation dialogs** — discarding
  a change to a deeply nested file showed the path running straight past the
  edge of the "Discard changes?" popup, because a path has no spaces to wrap
  at. Both the title and the body of every dialog now wrap anywhere in a long
  word, so the whole path stays inside the box — this also covered the
  "Delete <path>?" confirmation, which had the same fault (#2).

## [0.6.3] — 2026-08-20

The quiet release, for Windows. Fetching, pulling and pushing no longer flash
a terminal window across your screen and pull the keyboard out from under
whatever you were typing in — the small helper processes the app runs now stay
properly invisible.

### Fixed
- **Windows: no more console window flashing during remote operations** — on
  Windows, fetching, pulling, pushing or letting auto-fetch run would flash a
  PowerShell/terminal window on screen for a moment and steal keyboard focus
  from whatever you were typing in. Every helper process the app runs (the
  `git credential` handshake, `ssh-keygen`, the AI CLI probes, open/reveal in
  file manager) is now launched with `CREATE_NO_WINDOW`, so it stays invisible
  (#1).

## [0.6.2] — 2026-08-18

The right-there release: clicking a file now drops you directly on its first
change — no scroll animation, no travel from the top — and long file paths
truncate their folders instead of their filenames, so the part you actually
read always stays visible.

### Changed
- **Diffs open directly at the first change, no scroll animation** — clicking
  a file used to animate the scroll from the top of the diff down to the
  first change; the diff now simply appears already positioned there,
  GitKraken-style. The prev/next-change buttons (`N`/`P`) keep their smooth
  glide, since there the motion shows where you jumped.

### Fixed
- **Commit file lists keep the filename visible** — long paths in a commit's
  file list used to truncate from the right, cutting off exactly the part
  that matters (`Shop/Main/dbo/Stored Procedures/Order…`). The directory now
  truncates instead, dimmed GitKraken-style, so the filename always shows in
  full (`Shop/Main/dbo/Stored…/Orders_ApplyCustomerStatus.sql`),
  matching how the working-copy list already renders paths.

## [0.6.1] — 2026-08-17

The resolving release: the conflict resolver becomes a direct-manipulation
editor — click any result to edit it in place, take whole sides per conflict,
navigate with a GitKraken-style pill that keeps both panes in sync — merges
can be aborted right where you commit, and diffs open on the first change
instead of the top of the file.

### Added
- **Per-conflict hand editing** — click any conflict's result in the Output
  pane (resolved or not) and it turns into an inline editor: unresolved
  conflicts prefill both sides so the code can be aligned/merged, resolved
  blocks prefill the picked lines. Edits apply live as you type, Esc cancels
  the typing, clicking away keeps it, and nothing touches the disk until
  "Mark resolved". Edited lines carry a pencil marker, count toward the
  resolved total, and a hover undo button discards an edit back to the
  checkbox picks; the whole-file editor behind the header pencil still works
  as before.
- **Per-conflict "Take all A" / "Take all B"** — each conflict block carries
  its own take-a-whole-side checkboxes, so one click resolves that conflict
  without ticking line by line (the pane-header checkboxes still take a side
  for every conflict at once).
- **Abort merge next to the commit button** — during a merge the commit box
  shows an "Abort merge" button beside Commit (with the merge message already
  prefilled), and it stays visible even when the status is otherwise clean;
  the toolbar state badge menu still works and both paths now clear the
  prefilled merge message.
- **Diffs open at the first change** — clicking a file in the working copy or
  a commit now scrolls the diff straight to its first changed lines instead
  of the top of the file, and `N` / `P` step to the next / previous change
  from the keyboard (joining `[` / `]` for previous / next file, all now
  listed in the Shortcuts reference).

### Changed
- **Conflict navigation moved to the Output divider** — a centered
  "Conflict n of m" pill with prev/next arrows floats between the panes and
  the Output, GitKraken-style, instead of living in the window header; the
  resolver also auto-jumps to the first conflict on open and the arrows show
  even for a single conflict.
- **Quieter unresolved markers** — unresolved conflicts in the Output show
  the conflict's own content dimmed behind a red stripe (base version when
  the file has diff3 markers, side A otherwise) instead of a wordy red
  banner; a section resolved as a deletion shows a "(section deleted)" row
  instead of disappearing.

### Fixed
- **AI conflict explanations were invisible** — the ✨ button's answer used to
  render below the entire file at the bottom of the A/B panes, so clicking
  appeared to do nothing. The explanation now opens in a floating panel over
  the panes, with an immediate "Explaining conflict…" state while the AI
  works and a dismiss button.
- **Conflict resolver Output pane now follows the work** — picking lines or
  editing a conflict auto-scrolls the Output pane to that conflict's result,
  and the prev/next navigation keeps both panes in sync.
- **Hand edits preserve CRLF line endings** — editing a conflict in a
  Windows-authored (CRLF) file no longer rewrites that block with LF-only
  lines.
- **Hand-edit safety** — Esc now reverts the editor's typing instead of
  silently keeping it (a stray keystroke can no longer mark a conflict
  resolved with both sides duplicated), an emptied edit now previews and
  saves consistently as a deleted section, cancelling a "replace hand edits?"
  dialog no longer half-applies the replacement, and files that legitimately
  contain `<<<<<<<` mid-line no longer block "Mark resolved".

## [0.6.0] — 2026-08-16

The identity release: work and personal finally live side by side — profiles
bind a commit identity and hosting accounts to each repository so the right
name and the right token are used automatically, expired tokens announce
themselves instead of breaking pushes silently, and the diff view learns to
walk files.

### Added
- **Profiles** — identity profiles grew into full work/personal profiles: each
  bundles a commit identity (name + email) with the hosting accounts to use
  per host. A repository is assigned to one profile — asked once on the first
  commit or push when more than one profile exists, silent when there is only
  one — and the assignment lives in that repo's local config, so it can never
  be forgotten or leak to other repositories. The toolbar shows the assigned
  profile next to the branch name; switch it any time from the repository menu
- **Multiple accounts per host** — connecting a second account for the same
  host (work + personal GitHub) no longer deletes the first. Accounts are
  identified by host and username, each token has its own keychain entry
  (existing entries migrate automatically), one account per host is marked
  default, and if the server rejects the chosen account the other account for
  that host is offered before giving up
- **Account health checks** — opening Settings → Authentication re-verifies
  each stored token against its provider. Expired or revoked tokens show a
  clear warning with a one-click Reconnect that prefills everything except the
  new token; GitHub and GitLab tokens with a known expiry date show
  "expires in N days" before they die
- **Previous/next file navigation in the diff view** — arrows and `[` / `]`
  step through the files of a commit or the working copy without going back
  to the file list, with an "n of m" position indicator
- **"Create pull request" in the status bar** — whenever the current branch is
  a feature branch on a recognized forge, a quiet button in the footer (and a
  command palette entry) opens the pre-filled pull/merge request page on
  GitHub, GitLab (including self-hosted), or Bitbucket — there when you want
  it, silent when you don't

### Fixed
- A failed push or fetch on a host with a connected account now says that the
  account's token may have expired and points at Settings → Authentication,
  instead of a generic "credentials refused" message — and the account is
  marked unverified so Settings reflects reality

## [0.5.0] — 2026-08-15

The safety-and-speed release: interactive rebase lands, terminals and history
gain lifetimes, secrets move to the keychain, and a deep audit fixed every
bug it found — from a conflict-corrupting parser to app-freezing edge cases.

### Added
- **Interactive rebase** — right-click a commit in the graph and choose
  "Interactively rebase onto here…" to reorder, reword, squash, fixup, or drop
  the commits above it. The rebase is all-or-nothing: if a step would
  conflict, nothing is changed and the message names the commit to reorder or
  drop. Undo restores the previous state with one click
- **Select commits and squash them directly** — ⌘-click or shift-click to
  select several commits in the graph, then right-click for "Squash N
  commits" or "Drop N commits"; the rebase plan opens pre-filled so you can
  adjust the combined message and confirm in one click
- **Terminal sessions persist per repository** — switching to another repo tab
  and back reattaches the same shell with its scrollback and any running
  command intact. A session ends only when its repo tab is closed, the shell
  exits, or the app quits
- **File history covers the file's whole lifetime** — it loads 500 changes at
  a time with a "Show older changes" button instead of stopping at the 200
  most recent
- **AI API keys are stored in the OS keychain** instead of plaintext local
  storage, matching how hosting tokens are kept. Existing keys migrate
  automatically on first launch and are scrubbed from the old storage

### Fixed
- The "rebase" badge no longer sticks forever after a conflicted rebase was
  resolved by hand — the state badge in the toolbar is now a menu offering
  continue, abort, or "clear state, keep everything as is" for rebase, merge,
  cherry-pick, revert, and bisect states (previously the app had no way to
  continue or conclude a paused rebase at all)
- The conflict resolver no longer corrupts files whose content contains lines of
  8 or more marker characters (`========` dividers, setext/RST underlines) —
  markers are now matched at exactly 7 characters, and unresolved conflicts
  round-trip byte-for-byte, preserving diff3 base labels, CRLF line endings, and
  bare markers
- Switching repositories while a slow refresh or history load was still in
  flight could flip the app back to the previous repository, show one repo's
  history under another's header, or apply an older filter's results over a
  newer one — every async store action now discards stale responses
- The built-in terminal no longer kills your running shell on every commit,
  fetch, or file change — the session now survives refreshes and is only
  recreated when you switch repositories
- Pasting large input into the terminal (or a paused pager) could freeze the
  entire app — terminal, file, and watcher commands now run off the main thread
- Builds running inside the repository (`pnpm install`, `cargo build`) no
  longer cause a continuous refresh storm — the file watcher now ignores
  gitignored paths; changes arriving during a refresh trigger one trailing
  re-run instead of being dropped
- Merge, cherry-pick, and revert now check your git identity before touching
  the repository, so a missing user.name can no longer strand a repo
  mid-operation
- Force-pushing with tags no longer force-pushes the tags themselves
- Staging a broken symlink now stages it instead of deleting it from the index
- AI commit prefixes keep `$` sequences in branch names literal
- Undoing to an unknown reset mode is now rejected instead of silently
  performing a mixed reset

### Changed
- Large-repo performance: deep history scrolling no longer re-parses every
  skipped commit; the sidebar, working-copy lists, commit graph rows, and
  inspector re-render only when their own data changes; the selected commit's
  diff is no longer re-fetched while scrolling the graph; image diffs are
  capped at 10 MB per side instead of loading unbounded payloads; clone
  progress and AI requests generate less overhead
- The working copy's file lists are virtualized — a checkout touching
  thousands of files stays instant — and the conflict resolver virtualizes
  files over 1,500 lines, so a conflicted lockfile opens and scrolls smoothly
- Undo and redo of branch operations now verify the branch still points where
  it did — redoing a branch deletion can no longer discard commits made on a
  recreated branch

## [0.4.0] — 2026-08-11

Merging is the theme of this release: it now behaves the way the graph leads
you to expect, and explains itself along the way — dressed in new signature
themes and kept fresh by background fetching.

### Added
- **Moire Dusk and Moire Dawn signature themes** — a warm laterite dark and a
  sandstone light, with a kbach-inspired colonnade pattern (moire's baluster
  window columns) etched at low opacity into the welcome and splash screens.
  The ornament never appears behind the graph, diffs, or code, is invisible in
  every other theme, and your accent colour still applies on top. **Moire Dusk
  is the default for new installs**; existing users keep their chosen theme
- **Auto fetch** — the app fetches from your remote in the background (Settings
  → Git, default every minute, also on window focus), so teammates' commits
  appear on the graph by themselves. Failures are silent and back off
- **Repository tabs can be reordered by drag and drop**, and the order is
  remembered
- **A GitKraken-style conflict resolver.** Sides A and B sit in aligned panes
  with a checkbox on every line — take a whole side from the pane header, or
  cherry-pick individual lines. The Output pane below shows the clean merged
  result with no `<<<<<<<`/`>>>>>>>` markers: picked lines carry an A/B tag in
  their side's colour (in the order you picked them) and unresolved sections
  show a clear placeholder. Hand-editing moved behind an explicit pencil
  button, with the same guards as before
- **Commit details show a change-type summary** — "M 72 modified · A 57 added ·
  D 1 deleted" instead of a flat file count, and each file row's icon is tinted
  by its change type, matching the working copy's A/M/D/R colour convention
- **Ahead/behind badges cap at 99+** in the sidebar, toolbar, and status bar —
  a branch 1172 commits ahead no longer stretches its row; hover tooltips keep
  the exact count where one exists
- **The commit box pre-fills git's merge message** ("Merge branch 'x' into y")
  after a conflicted merge, so finishing the merge is one click once conflicts
  are resolved — it never overwrites a message you already typed
- **The drag-and-drop dialog explains each action** — merge (records a merge
  commit), fast-forward (moves the pointer), rebase (replays commits, rewrites
  history) — so the choice is clear without knowing git terminology

### Changed
- **"Already up to date" now shows as an info toast, not a green success** —
  everywhere an operation can report it (merge, pull, fast-forward)
- **Explicit branch merges now always create a merge commit** (like GitKraken).
  Previously, merging a branch whose changes were already contained in the
  source fast-forwarded — the branch pointer moved with no visible
  "Merge branch 'x' into y" commit on the graph, which read as "the merge did
  nothing". Drag-and-drop merge and the "Merge into current" context menus now
  record a real merge commit; the drop dialog offers a fast-forward option —
  shown only when the target is strictly behind, like GitKraken. Pull still
  fast-forwards when it can

### Fixed
- **The graph now updates when only remote refs change.** A fetch that moved
  `origin/…` without touching your checked-out branch used to refresh the file
  status only — new remote commits and behind-badges never appeared until a
  manual reload
- **Graph avatars on the first lane no longer have their coloured ring clipped**
  on the left edge of the graph column
- **Merge and rebase now always target the branch, never a same-named tag.** In
  repositories with a tag named like a branch (deployment tags such as `demo` or
  `production` are common), merging that branch silently resolved to the old
  tagged commit — the merge reported "Already up to date" or merged stale
  content. The graph's branch filter had the same flaw, so sidebar clicks could
  show a tag's old history instead of the branch's. Branch names now resolve to
  `refs/heads/…`, then `refs/remotes/…`, before anything else
- **Fast-forward merges no longer discard uncommitted changes.** The
  fast-forward path used a force checkout, silently wiping local edits; it now
  uses a safe checkout and refuses (with an error) if local changes would be
  overwritten, matching git's own behaviour
- **Drag-and-drop merge/rebase reads the current branch from the repository**,
  not from possibly stale UI state, before deciding whether to check out the
  target branch first

## [0.3.0] — 2026-08-10

Connecting to a remote is the theme of this release. Several controls looked
like they worked and did not; those are fixed or gone.

### Added
- **An SSH card in Settings → Authentication**: toggle the SSH agent, browse for
  a private key instead of typing a path, show and copy the matching public key
  (the thing you paste into GitHub/GitLab/Bitbucket), and generate a new ed25519
  key without leaving the app. Generation always picks a free filename, so an
  existing key can never be overwritten
- **A toggle for the system credential helper**: turn it off to stop gitmoire
  falling back to credentials saved by git or another client, so a configured
  account can be tested on its own

### Changed
- **Settings → Accounts is now Settings → Authentication**, holding both hosting
  accounts and SSH keys. Which credential applies was the most confusing thing
  about connecting to a remote — the tab now states it plainly (`https://`
  remotes use accounts, `git@` remotes use SSH keys). The Git tab keeps committer
  identity and profiles

### Fixed
- **Bitbucket accounts now use API tokens**: Bitbucket Cloud removed app
  passwords on 2026-07-28, so the tab pointed at a dead page and asked for a
  credential that no longer exists. The link now opens the Atlassian API token
  page, the hint names the required `read:repository:bitbucket` +
  `write:repository:bitbucket` scopes, and the username field asks for the
  Atlassian account email
- **Connecting an account verifies the token instead of always claiming success**:
  every row showed a green tick whether or not anything had been checked, and
  Bitbucket and other hosts saved any typed string as valid. Tokens are verified
  against the provider before saving where the provider supports it, the tick
  appears only for verified accounts, and unverified ones are labelled as such.
  Bitbucket verification also detects the real Bitbucket username from the
  Atlassian email, so the stored username is the one git actually needs
- **The "SSH private key" setting now does something**: present since the first
  commit, its value was never sent to the git engine — only `~/.ssh/id_ed25519`
  and `~/.ssh/id_rsa` were ever tried, so anyone with a differently-named key
  entered a path, saw no error, and still could not authenticate. The configured
  key is now tried ahead of the defaults, `~` is expanded, and each retry advances
  to the next candidate instead of re-offering the first one forever
- **AI provider settings survive switching providers**: model, base URL and API
  key were one shared record, so trying another provider for an hour and
  switching back meant re-entering everything. Each provider keeps its own
  settings now, restored on switch and across restarts. This also stops one
  provider's API key being sent to another
- **"Reduce motion" now reduces motion**: the toggle was stored and never read.
  It now disables the app's movement animations (dialogs, fades, slides, the
  diff caret, Framer Motion) — scoped to exactly those, so enabling it costs
  nothing while scrolling — and it defaults to your OS reduce-motion preference
  on first run
- **Several SSH keys work without the agent**: only the configured key plus
  `~/.ssh/id_ed25519` and `~/.ssh/id_rsa` were ever offered, so a second key
  under any other name was never tried. The other keypairs in `~/.ssh` are now
  offered too, up to five in total (servers refuse after a handful of failed
  attempts). Note that gitmoire does not read `~/.ssh/config` — `Host` and
  `IdentityFile` rules that work in your terminal do not apply here; use the
  SSH agent for per-host keys
- **OpenCode installed the recommended way is now detected**: the official
  installer puts the binary in `~/.opencode/bin` and adds PATH only to `.zshrc`,
  which neither the well-known-locations scan nor the login-shell fallback could
  see. That directory — plus pnpm's global bin and mise shims — is now scanned
  directly
- **Plan-limit and permission failures are explained**: HTTP 402 and 403 from a
  remote surfaced as raw libgit2 text (`unexpected http status code: 402;
  class=Http (34)`). They now carry a plain description and the error codes
  `plan_limit` / `forbidden`
- **Clone dialog describes authentication accurately**: it credited only the SSH
  agent and credential helper, never mentioning saved accounts — the first
  credential source the engine tries

### Removed
- **Settings that did nothing**: the "Git executable" field claimed to configure
  the built-in terminal but was read by no code (the terminal spawns your shell),
  and an unused `githubUser` value sat in stored settings. Both are gone, along
  with the Advanced card that held them and an unused `repo_discover` IPC command

## [0.2.0] — 2026-08-09

### Fixed
- **AI explanations no longer stick to the wrong commit**: selecting a
  different commit (or conflict file) clears the previous "Explain with AI"
  result instead of showing it under the new selection; an in-flight
  explanation can no longer land on a commit you've already navigated away from
- **AI explanation panels no longer clip long lines**: unbreakable tokens
  (long paths, URLs) in "Explain with AI" output and commit bodies now wrap
  instead of overflowing the inspector/conflict panels, and the assistant is
  instructed to answer in plain text (no raw markdown syntax on screen)
- **Commit message drafts no longer leak between repositories**: the draft (and
  the amend checkbox) was plain component state, so switching tabs/repos showed
  one project's unfinished message in another project's commit box. Drafts are
  now stored per repository path — each repo keeps its own draft, drafts survive
  app restarts, and committing clears only that repo's draft.

### Added
- **Customizable commit message style**: Settings → AI Assistant now has a
  "Commit message style" section — pick Conventional commits, Plain summary, or
  describe your own convention in plain words. Branch prefix rules
  (`staging → [support]`, `feature/* → [{suffix}]`, tokens `{branch}`,
  `{suffix}`, `{ticket}`; first match wins) are enforced by gitmoire itself
  after generation, so the prefix always holds even if the model ignores it. A
  live preview shows what the current branch would produce. The style config is
  structured per capability so future AI features (e.g. code review) can carry
  their own conventions.
- **AI features without an API key — use the AI CLI you already have**: a new
  "Installed AI CLI" provider in Settings → AI Assistant detects Claude Code,
  Codex CLI, Gemini CLI, OpenCode and Antigravity CLI (`agy`, model overrides
  like `gemini-3.1-pro-high`) on your machine and runs them locally for
  commit messages, diff explanations, conflict help and reviews. Requests go
  through the CLI's own login and quota — gitmoire stores no key and sends
  nothing anywhere itself. Each request is a one-shot prompt executed in a
  neutral directory (Codex runs sandboxed read-only), with a timeout and
  ANSI-clean output parsing; an optional model override passes through to the
  CLI. Detection survives Finder-launched sessions (GUI apps don't inherit the
  shell PATH) via well-known install locations plus a login-shell fallback.

## [0.1.3] — 2026-08-09

### Fixed
- **Filtered graph no longer explodes lanes**: searching commits or filtering
  by author renders a clean flat results list — one aligned avatar column with
  ref badges inline — instead of dots drifting endlessly to the right over the
  commit messages (parents outside the filter used to open a new lane per
  commit that was never freed)
- **Commit dots can no longer paint over message text**: the graph gutter
  clips its contents and pins the node inside the visible area even on very
  wide graphs
- **First-lane avatars were clipped on their left edge**: the lane origin now
  leaves room for the full avatar circle
- **Relative times no longer wrap to two lines**: the time column fits the
  widest value ("11mo ago") on a single line
- **Website**: docs pages now emit their own meta description and a correct
  per-page canonical URL (previously every page canonicalized to the
  homepage); footer "Contributing" link no longer 404s; docs titles are
  sentence-cased

### Changed
- **Large diffs scroll smoothly** (huge SQL/data files): word-level diff
  degrades gracefully on very long line pairs instead of building an O(m×n)
  token table, syntax highlighting skips extremely long lines and caches
  per-line results, fewer offscreen rows are rendered, and diffs over 3000
  lines stay on the virtualized no-wrap path (the wrap toggle disables itself
  with an explanatory hint)
- **Website install section** reads the latest release version from GitHub at
  build time and the site redeploys automatically when a release is published
  — no more hardcoded version drifting stale

### Added
- **Marketing website** (`apps/website`, Astro 5): hero, features, screenshot
  gallery, performance, AI, install, and open-source sections with dark/light
  themes — deployed to GitHub Pages at `https://gitmoire.app/` (custom domain,
  root base path) with SEO meta, Open Graph, sitemap, and JSON-LD
  `SoftwareApplication` structured data
- **Docs on the website**: repo `docs/*.md` now render on-site at
  `https://gitmoire.app/docs/` (sidebar navigation, breadcrumbs, sitemap) —
  no more tab-switching to GitHub; the GitHub repo stays for source/releases
- **One-line terminal installs** on the website: copy-button quick-install
  commands per OS (dmg with `xattr -cr`, NSIS exe, AppImage)
- **Getting Started guide** (`docs/Getting-Started.md`): first-launch steps
  per platform, now linked from the website install section

### Fixed
- **OG image clipped at the right edge**: headline reduced to fit the 1200px
  canvas, and the `og:image` URL is cache-busted (`?v=3`) so messaging apps
  (Telegram/Slack) refetch the corrected preview

## [0.1.2] — 2026-08-05

### Added
- **Find in diff**: ⌘F over any diff (center panel and file history) — live
  match count, Enter/⇧Enter navigation with wraparound, case toggle,
  pixel-perfect highlights measured from the rendered text, and the view
  scrolls **both vertically and horizontally** to each match
- **12 popular editor themes**: VS Code Dark+/Light+, GitHub Dark/Light,
  One Dark Pro, Tokyo Night, Catppuccin Mocha/Latte, Dracula, Nord,
  Ayu Dark/Light — full surface + syntax palettes, picked from a swatch grid
  in Settings; the accent color works on every theme
- **Folder tree everywhere**: a persisted List/Tree toggle for the working
  copy *and* commit file lists — collapsible folders with counts, deep
  single-child chains compressed into one row
- **Stash previews**: click a stash in the sidebar to see its message,
  author, and full file diffs before applying
- **Commit graph keyboard navigation**: ↑/↓ walk commits, Home/End jump to
  newest/oldest, selection auto-scrolls
- **Copy from diffs**: right-click offers Copy (selected text) and Copy line
  in every diff — commit and file-history diffs included
- **Diffs feel like a read-only editor**: click a pane to place a blinking
  caret, then ⌘A selects just that side (old or new) and ⌘C copies its full
  text — every line, correctly formatted, straight from the diff data.
  "Select all" also sits in the right-click menu
- **The living graph**: author avatars are the commit nodes (merges stay
  dots), and a BRANCH/TAG rail docks one pill per branch beside the graph —
  laptop/cloud icons for local/origin presence, ✓ on the checked-out branch,
  lane-colored connectors, hover to expand long names. Double-click a pill
  to checkout; right-click for checkout/merge/rebase/pull/push/copy

### Changed
- Working copy reordered: **Changes on top, Staged at the bottom** next to
  the commit box — staging moves files toward the commit
- Duplicate diff-view toggles removed from the inspector header

## [0.1.1] — 2026-08-04

### Added
- **Repository tabs**: a GitKraken-style strip above the toolbar — one tab per
  open project, click to switch, ✕/middle-click to close, ＋ to open another;
  tabs persist across restarts
- **Submodules, first-class**: right-click a submodule → **Open as repository**
  (full graph, history — double-click works too), **Update** (init + checkout
  the recorded commit, now authenticated through the full credential chain so
  private hosts work), Copy path
- **Remote management**: right-click a remote → Fetch, **Edit remote…**
  (rename + URL), **Remove remote…** (confirmed; the server is untouched)
- **Status bar**: current branch, commits to push/pull, working-copy state,
  a zoom picker (50–200%), and the app version doubling as a
  check-for-updates button
- **Minimap scrubbing**: drag the diff overview rail to scroll, like a
  scrollbar thumb

### Fixed
- Opening file history while a diff preview was open showed nothing until the
  diff was closed — it now takes over the center area
- Sidebar remote entries no longer wrap the raw URL (name + tooltip instead)
- Zoom honors exact levels (50–200%) instead of clamping to 60–160% and
  rounding to the nearest 10%

## [0.1.0] — 2026-08-04

The first release. 🏛️

### Repository & history
- Open, clone (with progress), init, and search recent repositories; instant repo switcher
- Virtualized commit graph (100k-commit repositories stay smooth) with search,
  author and branch filters, ref/tag/HEAD decorations, and merge topology
- **WIP row** pinned above the graph whenever the working tree has changes
- Live filesystem watcher — external edits and terminal commits appear within ~½s

### Committing & review
- Stage/unstage files, **individual hunks, and individual lines** (right-click
  a line in any diff view mode); discard file/line/all with verified outcomes
  (submodule-aware explanations, pair-aware line restore)
- Auto-growing commit box with 50/72 summary counter; hidden when the tree is clean
- Full-width diff view with **minimap**, previous/next-change navigation,
  inline & side-by-side, word-level diff, whole-file mode, image diffs —
  virtualized for any file size, editor-grade smooth scrolling and panning
- **File history**: ⌘K → "File history…" (or right-click a file) — docked
  commit list showing who changed the file and when, one-click diff switching,
  side panels auto-collapse for a full-width review
- **Built-in file editor**: right-click → Edit file, ⌘S saves in place

### Branching & operations
- Branch **folder tree** with right-click context menu: checkout, merge, rebase,
  **pull/push per branch** (fast-forward without checkout), create branch here,
  rename, delete
- **Drag a branch onto another** to merge or rebase
- Cherry-pick, revert (conflict-safe, merge-aware), reset (soft/mixed/hard)
- **Undo/redo (⌘Z/⌘⇧Z)** for commits, checkouts, merges, rebases, cherry-picks,
  resets, reverts and branch operations — with repo-moved and dirty-tree guards

### Conflicts
- Visual resolver: checkbox per side (keep both!), conflict-to-conflict
  navigation, and a fully **editable result pane** with marker guards

### Accounts & identity
- Multi-provider **hosting accounts** (GitHub, GitLab.com, self-hosted GitLab,
  Bitbucket) — tokens in the OS keychain, matched to remotes by host
- **Identity profiles** (work/personal) applied per-repository — immune to other
  tools rewriting the global gitconfig

### Experience
- ⌘K command palette, built-in PTY terminal, resizable panels, collapsible sidebar
- Dark/light themes + **5 accent colors**; UI zoom (⌘±); Gravatar author avatars
- Product-grade Settings window (navigation rail, titled sections)
- AI assistant with pluggable providers (OpenAI, Anthropic, Gemini, Ollama,
  LM Studio): commit messages, diff/conflict explanations, PR descriptions, reviews

[Unreleased]: https://github.com/dark-magic-studios/gitmoire/compare/v0.15.1...HEAD
[0.15.1]: https://github.com/dark-magic-studios/gitmoire/compare/v0.15.0...v0.15.1
[0.15.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.6...v0.7.0
[0.6.6]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.5...v0.6.6
[0.6.5]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.4...v0.6.5
[0.6.4]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.3...v0.6.4
[0.6.3]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.2...v0.6.3
[0.6.2]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/dark-magic-studios/gitmoire/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.4.0...v0.5.0
[0.4.1]: https://github.com/dark-magic-studios/gitmoire/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/dark-magic-studios/gitmoire/compare/v0.1.3...v0.2.0
[0.1.3]: https://github.com/dark-magic-studios/gitmoire/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/dark-magic-studios/gitmoire/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/dark-magic-studios/gitmoire/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/dark-magic-studios/gitmoire/releases/tag/v0.1.0
