---
name: gitmoire-orchestration
description: Coordinate several coding agents through gitmoire. Use when you were launched by gitmoire with GITMOIRE_AGENT / GITMOIRE_RUN set, when asked to orchestrate, split work across agents, run a battleplan, start another agent, or report that a task is done / waiting for the user.
---

# gitmoire orchestration

gitmoire runs agents in tabs on its Agents screen and gives them one tool to talk to each other: the `gitmoire agent` CLI. Messages travel through a local log, so every command works from any terminal, with or without the app window focused.

Check who you are first:

```bash
echo "$GITMOIRE_AGENT / $GITMOIRE_RUN / $GITMOIRE_REPO"
```

- `GITMOIRE_AGENT` — your callsign. Others address you by it. The planner is always `orchestrator`.
- `GITMOIRE_RUN` — the run (one battleplan) you belong to.
- `GITMOIRE_REPO` — the repository the run targets.

If `gitmoire` is not found on your PATH, call the same commands through `"$GITMOIRE_CLI" _agent <command>` (for example `"$GITMOIRE_CLI" _agent status`). On Windows, always run it from `cmd` or Git Bash rather than directly from PowerShell, or output and exit codes can be lost.

If these are empty you were not launched by gitmoire. You can still use the CLI, but messages land in the `adhoc` run.

## Commands

```bash
gitmoire agent start --name api --role developer --worktree feat/api --prompt-file task.md
gitmoire agent start --name reviewer --role reviewer --prompt-file review.md
gitmoire agent notify --to orchestrator --status done "API routes + tests green"
gitmoire agent notify --to orchestrator --status waiting "Need a decision: REST or GraphQL?"
gitmoire agent notify --to api --status info --wake "Schema is final, rebase on main"
gitmoire agent inbox            # unread messages for you (advances your cursor)
gitmoire agent wait --for api,ui --timeout 1800
gitmoire agent plan battleplan.json
gitmoire agent status
```

`--role planner|developer|reviewer` makes gitmoire use the provider and model the user configured for that role. Do not pass `--agent` or `--model` unless the user asked for a specific one.

Prefer `--prompt-file` over `--prompt` for anything longer than a sentence, which avoids shell quoting problems, especially on Windows `cmd`.

Statuses: `done`, `waiting` (needs the human), `blocked` (cannot continue, wakes whoever is waiting on you), `info` (FYI).

`--wake` types the message into the target agent's terminal. Use it only when the target should react now; otherwise they pick it up with `inbox`.

## If you are a worker

1. Do exactly the task in your prompt, inside your own worktree. Do not touch files outside it and do not switch branches.
2. Commit your work on your branch with a clear message before reporting.
3. When you need the human (a question, a permission, an ambiguous requirement), run `notify --status waiting "<the question>"` **first**, then ask it in your terminal. gitmoire alerts the user and tags your tab.
4. If another task must finish first, run `gitmoire agent wait --for <callsign>` instead of polling.
5. When finished, run `notify --to orchestrator --status done "<one-paragraph summary: branch, what changed, how it was verified>"`, then stop. Do not start new work.
6. If you cannot proceed, run `notify --status blocked "<why>"`.

## If you are the orchestrator

Work in three phases and do not skip ahead.

**1. Interrogate.** Read the task. Explore the repo enough to ask informed questions. Ask the user in this terminal, a few at a time, about scope, acceptance criteria, constraints and anything that would change how the work is split. If the task is a Linear issue ID or URL, fetch it with whatever Linear tool you have first. Stop asking when you could write a plan without guessing.

**2. Battleplan.** Write `battleplan.json` and submit it:

```json
{
  "summary": "One paragraph: the approach and why it is split this way.",
  "tasks": [
    {
      "id": "api",
      "title": "Add the /export endpoint",
      "prompt": "Self-contained instructions: goal, files to touch, acceptance criteria, how to test.",
      "agent": "claude",
      "branch": "feat/export-api",
      "isolated": true,
      "dependsOn": []
    }
  ]
}
```

Rules for a good plan:

- Tasks must be independent enough to run in parallel; put real ordering in `dependsOn`. Prefer 2–6 tasks.
- `id` is the callsign: lowercase letters, digits and dashes. `orchestrator`, `all` and `user` are reserved.
- Every `prompt` must stand alone. Workers have not seen this conversation.
- Give each task its own files where possible so branches do not conflict.
- Leave `isolated: true` (own worktree) unless a task only reads.

Run `gitmoire agent plan battleplan.json`. It **blocks** until the user approves or rejects the plan in gitmoire. On approval gitmoire creates the worktrees and starts every worker; the command prints their callsigns. On rejection read the feedback, revise the plan and submit it again.

**3. Supervise.**

- `gitmoire agent wait --for api,ui` blocks until all of them report `done` (exit 0), or returns exit 4 as soon as one reports `blocked`.
- Without `--for`, `gitmoire agent wait` returns on the next message sent to you.
- Use `gitmoire agent status` for a snapshot.
- When workers are done, write `review.md` (branches to review, what to check, how to report) and run `gitmoire agent start --name reviewer --role reviewer --prompt-file review.md`, then `gitmoire agent wait --for reviewer`. Summarise the review and tell the user what to merge. Do not merge or push without being asked.
- A worker with `waiting` status needs the user, not you. Tell the user which tab to open.

## Etiquette

- One notification per milestone. Do not spam `info`.
- Never invent a callsign. Valid targets are `orchestrator`, `all`, and the ids in the battleplan.
- Never print or forward secrets in messages.
