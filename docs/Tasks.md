# Task providers

gitmoire loads **your** tasks from connected providers in the sidebar **Issues** section. This slice ships **Linear** and a local **TASKS.md** file; ClickUp, Todoist, Jira, and Plane will plug into the same adapter later.

## Linear

1. Open **Settings → Issues**.
2. Under **Task providers**, leave **Linear** enabled.
3. Save a **personal API key** (stored in the OS keychain, not in config).
4. Switch to **Repository** scope, pick your repo, and map a **Linear project**.

Assigned issues in that project appear under **Issues**, grouped with other providers.

## TASKS.md

Add a `TASKS.md` file at the **repository root**. Checkbox lines become tasks:

```markdown
# My feature

- [ ] First task
- [x] Finished task
  - [ ] Nested open task
```

- Status is **open** or **done** from `[ ]` / `[x]` (also `*` bullets).
- **Headings** (`# …`) set the group label in the panel.
- Checkboxes **inside fenced code blocks** are ignored.
- Tasks are matched by a **slug** of the title (duplicate titles get `-2`, `-3`, … suffixes).
- gitmoire **reads only** — it never writes to `TASKS.md`.
- When the file changes on disk, the app refreshes tasks on the next repository watcher tick.

No network or credentials are required.

## Create a branch from a task

Select a task in the sidebar, then **Create branch**. gitmoire uses the **branch template** from **Settings → Issues** (default `{id}-{slug}`):

- `{id}` — task key when present (e.g. `ENG-12`), otherwise the task id.
- `{slug}` — a git-safe slug from the title.

The branch is linked to the task for this repository (same mapping Linear write-back uses). If the name already exists, gitmoire appends `-2`, `-3`, …