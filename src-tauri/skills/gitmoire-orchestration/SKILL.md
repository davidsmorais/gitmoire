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

- `GITMOIRE_AGENT` — your callsign. Others address you by it. The session manager is always `orchestrator`; `planner`, `reviewer` and `fixer-*` are agents it spawns.
- `GITMOIRE_RUN` — the run (one battleplan) you belong to.
- `GITMOIRE_REPO` — the repository the run targets.

If `gitmoire` is not found on your PATH, call the same commands through `"$GITMOIRE_CLI" _agent <command>` (for example `"$GITMOIRE_CLI" _agent status`). On Windows, always run it from `cmd` or Git Bash rather than directly from PowerShell, or output and exit codes can be lost.

If these are empty you were not launched by gitmoire. You can still use the CLI, but messages land in the `adhoc` run.

## Commands

```bash
gitmoire agent start --name api --role developer --worktree feat/api --prompt-file task.md
gitmoire agent start --name planner --role planner --prompt-file plan-brief.md
gitmoire agent start --name reviewer --role reviewer --prompt-file review.md
gitmoire agent start --name fixer-api --role fixer --worktree feat/api --prompt-file fix.md
gitmoire agent notify --to orchestrator --status done "API routes + tests green"
gitmoire agent notify --to orchestrator --status waiting "Need a decision: REST or GraphQL?"
gitmoire agent notify --to api --status info --wake "Schema is final, rebase on main"
gitmoire agent inbox            # unread messages for you (advances your cursor)
gitmoire agent wait --for api,ui --timeout 1800
gitmoire agent plan battleplan.json
gitmoire agent status
```

`--role orchestrator|planner|developer|reviewer|fixer` makes gitmoire use the provider and model the user configured for that role. Do not pass `--agent` or `--model` unless the user asked for a specific one.

`--worktree <branch>` runs the agent on that branch: gitmoire creates a worktree when the branch is free, and reuses the worktree already holding it when it is not. That is how a fixer joins the worker's checkout instead of fighting it for the branch.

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

You own the session: you decide how many agents to run, which role plays each part, and when the work is done. Work in phases and do not skip ahead.

**1. Interrogate.** Read the task. Explore the repo enough to ask informed questions. Ask the user in this terminal, a few at a time, about scope, acceptance criteria, constraints and anything that would change how the work is split. If the task is a Linear issue ID or URL, fetch it with whatever Linear tool you have first. Stop asking when you could write a plan without guessing.

**2. Split the work.** For a small task write the plan yourself. For a larger one, delegate it: write `plan-brief.md` and run `gitmoire agent start --name planner --role planner --prompt-file plan-brief.md`, then `gitmoire agent wait --for planner`. Tell the planner to submit the plan and to notify you with the worker callsigns and branches once it is approved.

**3. Run the battleplan.** Write or receive `battleplan.json` and submit it:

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
- `id` is the callsign: lowercase letters, digits and dashes. `orchestrator`, `planner`, `reviewer`, `fixer`, `all` and `user` are reserved.
- Every `prompt` must stand alone. Workers have not seen this conversation.
- Give each task its own files where possible so branches do not conflict.
- Leave `isolated: true` (own worktree) unless a task only reads.

Run `gitmoire agent plan battleplan.json`. It **blocks** until the user approves or rejects the plan in gitmoire. On approval gitmoire creates the worktrees and starts every worker; the command prints their callsigns. On rejection read the feedback, revise the plan and submit it again.

**4. Supervise.**

- `gitmoire agent wait --for api,ui` blocks until all of them report `done` (exit 0), or returns exit 4 as soon as one reports `blocked`.
- Without `--for`, `gitmoire agent wait` returns on the next message sent to you.
- Use `gitmoire agent status` for a snapshot.
- A worker with `waiting` status needs the user, not you. Tell the user which tab to open.

**5. Review, then fix.**

- Write `review.md` (branches to review, what to check, how to report) and run `gitmoire agent start --name reviewer --role reviewer --prompt-file review.md`, then `gitmoire agent wait --for reviewer`.
- If the review is clean, go to step 6.
- If it found issues, write `fix.md` per branch with the exact findings and run `gitmoire agent start --name fixer-<task> --role fixer --worktree <branch> --prompt-file fix.md`. The fixer joins the branch's existing worktree, fixes, commits and reports. Wait for all fixers.
- Run the reviewer again over the changed branches and repeat while there are findings. Three rounds maximum, then stop and report what is still open.

**6. Report.** Summarise what changed, which branches are ready, and what the last review said. Tell the user what to merge. Do not merge or push without being asked.

## If you are a fixer

1. You run on the branch the review criticised, in the worktree gitmoire gave you (it reuses the worker's). Read `fix.md` (or your prompt), then the review it quotes.
2. Fix only what the review asked for, in that worktree, on that branch. Do not switch branches, do not create new ones, and do not rewrite unrelated code.
3. Run the checks the review names. Commit the fixes on the same branch with a message that says what the review asked for.
4. `gitmoire agent notify --to orchestrator --status done "<branch, what you fixed, how you verified it>"`. If a finding is wrong or impossible, say so with `--status blocked` and your reasoning instead of guessing.
5. Do not start a reviewer yourself. The orchestrator owns the loop.

## Etiquette

- One notification per milestone. Do not spam `info`.
- Never invent a callsign. Valid targets are `orchestrator`, `all`, the ids in the battleplan, and the agents the orchestrator started (`planner`, `reviewer`, `fixer-<task>`).
- Never print or forward secrets in messages.
