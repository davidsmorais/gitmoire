# Roadmap

Updated for v0.17.1. Shipped work lives in [CHANGELOG.md](../CHANGELOG.md); ideas and requests are welcome in [issues](https://github.com/dark-magic-studios/gitmoire/issues).

## Next

- [ ] AI rebase assist: a `suggestRebase` capability that proposes the interactive-rebase todo, validated, with a revertible preview
- [ ] Worktree per pull request: fetch any PR ref (fork PRs included) into a new worktree, with "+ AI CLI" from the PR list and detail view
- [ ] `gitmo difftool` / `gitmo mergetool`: let git hand external diffs and merges to gitmoire

## Later — Power

- [ ] Plugin host (palette commands, sidebar sections, inspector tabs)
- [ ] Custom actions imported from a repository file, behind a trust prompt
- [ ] Multi-repo workspaces
- [ ] Performance: commit-graph file support for instant cold opens
- [ ] Push and fetch hook execution
- [ ] Stash and WIP nodes get their own graph lane treatment

## Housekeeping

- [ ] Rename `@darkmagicstudios/*` packages to `@gitmoire/*`, migrating config and keyring keys with backwards compatibility

Non-goals: telemetry, accounts or a cloud service; enterprise admin tooling; built-in CI dashboards.
