# Task providers

gitmoire loads **your** tasks from connected providers in the sidebar **Issues** section. This slice ships **Linear** and a local **TASKS.md** file; ClickUp, Todoist, Jira, and Plane plug into the same adapter later.

The **Issues** section shows when GitHub/GitLab/Bitbucket issues are enabled for the open repo, when a **Linear project** is mapped for that repo, or when **`TASKS.md` exists** and the TASKS.md provider is enabled. Connect keys, map projects, and edit the branch template under **Settings → Issues**.

## Linear

1. Open **Settings → Issues**.
2. Under **Task providers**, leave **Linear** enabled.
3. Save a **personal API key** (stored in the OS keychain, not in config).
4. Switch to **Repository** scope, pick your repo, and map a **Linear project**.

Assigned issues in that project appear under **Issues**, including **Done** and **All** filters. Linear rows support the same actions as before: **New worktree**, **Deliver to orchestrator**, **Open in browser**, and **Copy agent prompt** (right-click or the row actions button). Priority badges and label text are included in sidebar search.

Without a mapped project, gitmoire does **not** list every assigned Linear issue in every repository. If you have a key but no project mapping yet, the panel asks you to map a project — not to reconnect Linear.

When `TASKS.md` changes on disk, only the TASKS.md provider reloads; Linear is not refetched on every repository watcher tick. Turning a provider off or on takes effect immediately in the Issues section and task counts.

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
- When the file changes on disk, the app refreshes TASKS.md tasks on the next repository watcher tick.

No network or credentials are required.

## Create a branch from a task

Select a task in the sidebar, then **Create branch**. gitmoire uses the **branch template** from **Settings → Issues** (default `{id}-{slug}`):

- `{id}` — task key when present (e.g. `ENG-12`), otherwise the task id.
- `{slug}` — a git-safe slug from the title.
- When the id already equals the slug (typical TASKS.md ids), the template collapses `{id}-{slug}` to a single segment.

The branch is linked to the task for this repository before checkout. Linear write-back uses the task on the row, not a separate issues cache. If the name already exists, gitmoire appends `-2`, `-3`, …
