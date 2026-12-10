# Roadmap

Updated for v1.0.0. Shipped work lives in [CHANGELOG.md](../CHANGELOG.md); ideas and requests are welcome in [issues](https://github.com/davidsmorais/gitmoire/issues). Tracked work lives in [Linear](https://linear.app/david-morais/project/gitmoire-fa812936927d).

## Now — shipping

- [ ] Stream AI responses: stream chunks to the webview for commit message, explain and PR description; providers parse SSE/NDJSON, `AiResultDialog` renders incrementally

## Next

- [ ] Time machine: scrub every HEAD state from the reflog plus discarded hunks/files, preview and restore in one click
- [ ] AI rebase assist: a `suggestRebase` capability that proposes the interactive-rebase todo, validated, with a revertible preview
- [ ] Worktree per pull request: fetch any PR ref (fork PRs included) into a new worktree, with "+ AI CLI" from the PR list and detail view
- [ ] `gitmo difftool` / `gitmo mergetool`: let git hand external diffs and merges to gitmoire

## Later — Power

- [ ] Custom actions imported from a repository file, behind a trust prompt
- [ ] Multi-repo workspaces
- [ ] Performance: commit-graph file support for instant cold opens
- [ ] Push and fetch hook execution
- [ ] Stash and WIP nodes get their own graph lane treatment
- [ ] Task integrations: ClickUp, Todoist, Jira, Plane and tasks.md behind a shared `TaskProvider` adapter
- [ ] Signed-commit verification badge in graph and inspector
- [ ] Make discard undoable: snapshot discarded content so `⌘Z` restores it

## Housekeeping

- [ ] Rename `@darkmagicstudios/*` packages to `@gitmoire/*`, migrating config and keyring keys with backwards compatibility
- [ ] Repo hygiene: restore CI workflow, fix doc drift, remove stray files, split giant files

Non-goals: telemetry, accounts or a cloud service; enterprise admin tooling; built-in CI dashboards.
