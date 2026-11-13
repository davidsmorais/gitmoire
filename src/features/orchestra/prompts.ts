import { isRoleId, sanitizeModel } from './roles';
import type { OrchestraIssueRef, OrchestraMessage, Plan, PlanTask, StartSpec } from './types';

export const ORCHESTRATOR_CALLSIGN = 'orchestrator';

const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
const RESERVED = new Set(['orchestrator', 'planner', 'reviewer', 'fixer', 'all', 'user']);

export function newRunId(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 8);
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
}

export function composeOrchestratorTask(issue: string | null, instructions: string): string {
  const issueText = issue?.trim() ?? '';
  const extra = instructions.trim();
  if (!issueText) return extra;
  if (!extra) return issueText;
  return [issueText, '', '## Additional instructions from the user', '', extra].join('\n');
}

export function isCallsign(value: unknown): value is string {
  return typeof value === 'string' && SLUG.test(value);
}

export function parsePlan(value: unknown): Plan | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as { summary?: unknown; tasks?: unknown };
  if (!Array.isArray(raw.tasks) || raw.tasks.length === 0) return null;
  const tasks: PlanTask[] = [];
  for (const entry of raw.tasks) {
    if (!entry || typeof entry !== 'object') return null;
    const t = entry as Record<string, unknown>;
    if (!isCallsign(t.id) || RESERVED.has(t.id)) return null;
    if (typeof t.prompt !== 'string' || !t.prompt.trim()) return null;
    tasks.push({
      id: t.id,
      title: typeof t.title === 'string' && t.title.trim() ? t.title : t.id,
      prompt: t.prompt,
      agent: typeof t.agent === 'string' ? t.agent : null,
      model: sanitizeModel(t.model) || null,
      branch: typeof t.branch === 'string' && t.branch.trim() ? t.branch : null,
      isolated: t.isolated !== false,
      dependsOn: Array.isArray(t.dependsOn) ? t.dependsOn.filter(isCallsign) : [],
    });
  }
  return { summary: typeof raw.summary === 'string' ? raw.summary : '', tasks };
}

export function parseStartSpec(message: OrchestraMessage): StartSpec | null {
  const d = message.data as Record<string, unknown> | null;
  if (!d || typeof d !== 'object') return null;
  if (typeof d.prompt !== 'string' || !d.prompt.trim()) return null;
  if (typeof d.repo !== 'string' || !d.repo) return null;
  if (!isCallsign(d.name)) return null;
  return {
    name: d.name,
    prompt: d.prompt,
    agent: typeof d.agent === 'string' ? d.agent : null,
    model: sanitizeModel(d.model) || null,
    role: isRoleId(d.role) ? d.role : null,
    worktree: typeof d.worktree === 'string' && d.worktree ? d.worktree : null,
    repo: d.repo,
  };
}

export function workerBranch(run: string, task: Pick<PlanTask, 'id' | 'branch'>): string {
  return task.branch?.trim() || `agent/${run}-${task.id}`;
}

function protocol(callsign: string): string {
  return [
    '## Talking to other agents (gitmoire)',
    `You are \`${callsign}\`. Your identity is in $GITMOIRE_AGENT, $GITMOIRE_RUN and $GITMOIRE_REPO.`,
    '- Report to a teammate: `gitmoire agent notify --to <callsign> --status <done|waiting|blocked|info> "message"`',
    '- Read your messages: `gitmoire agent inbox`',
    '- Wait on teammates: `gitmoire agent wait --for <callsign>[,<callsign>]`',
    '- Start another agent: `gitmoire agent start --name <callsign> [--role orchestrator|planner|developer|reviewer|fixer] [--worktree <branch>] --prompt-file <file>`',
    '- Full guide: the `gitmoire-orchestration` skill. If `gitmoire` is not found, run the same commands as `"$GITMOIRE_CLI" _agent <command>` (for example `"$GITMOIRE_CLI" _agent notify --to orchestrator --status done "..."`).',
  ].join('\n');
}

export function buildOrchestratorBrief(input: {
  task: string;
  run: string;
  repoPath: string;
  issue?: OrchestraIssueRef | null;
}): string {
  const issue = input.issue;
  const issueNote = issue
    ? [
        '## The issue the user delivered',
        `${issue.source} ${issue.label}: ${issue.title}`,
        issue.url,
        'Its text is in the task above — treat that as the source of truth and do not fetch it again.',
      ].join('\n')
    : 'If the task above is a Linear issue ID or URL, fetch the issue yourself (Linear MCP or CLI) before anything else. If you cannot, ask the user to paste the text.';
  return [
    '# You are the gitmoire orchestrator',
    '',
    `Run: ${input.run}`,
    `Repository: ${input.repoPath}`,
    '',
    '## The task',
    input.task.trim(),
    '',
    issueNote,
    '',
    protocol(ORCHESTRATOR_CALLSIGN),
    '',
    '## Your job, in order',
    '1. **Interrogate.** Explore the repo, then ask the user clarifying questions in this terminal, a few at a time. Cover scope, acceptance criteria, constraints, and anything that changes how the work splits. Stop when you could plan without guessing.',
    '2. **Split the work.** You own the session, so decide how many agents to run and in what order. For a small task, write `battleplan.json` (summary + tasks with id, title, prompt, branch, isolated, dependsOn) in the current directory yourself. For a larger task, write `plan-brief.md` and run `gitmoire agent start --name planner --role planner --prompt-file plan-brief.md`, then `gitmoire agent wait --for planner`; ask the planner to submit the plan and report the worker callsigns and branches back to you. Do not set `agent` on tasks — gitmoire launches workers with the feature-developer provider the user picked.',
    '3. **Run the battleplan.** If the planner submitted it, you only wait for the approval answer; otherwise run `gitmoire agent plan battleplan.json` yourself. Either way it blocks until the user approves or rejects the plan in gitmoire; on approval gitmoire starts every worker in its own worktree. On rejection, take the feedback, revise and resubmit.',
    '4. **Supervise.** Use `gitmoire agent status` and `gitmoire agent wait --for <ids>` until the workers are done. A `waiting` worker needs the user: say which tab. Do not re-run finished work yourself.',
    '5. **Review, then fix.** Write `review.md` (which branches to review, what to check, how to report) and run `gitmoire agent start --name reviewer --role reviewer --prompt-file review.md`, then `gitmoire agent wait --for reviewer`. If the review finds issues, write `fix.md` per branch and run `gitmoire agent start --name fixer-<task> --role fixer --worktree <branch> --prompt-file fix.md`; gitmoire reuses the branch’s worktree so the fixer lands in the same checkout as the worker. Wait for the fixers, run the reviewer again over what changed, and repeat until the review is clean. Three rounds maximum — then report what is still open instead of looping.',
    '6. **Report.** Summarise what changed, which branches are ready, and what the last review said. Do not merge or push unless asked.',
    '',
    'gitmoire picks the provider and model the user chose for each role. Do not pass `--agent` or `--model` unless asked.',
    '',
    'Each task prompt must stand alone: workers have not seen this conversation.',
    '',
  ].join('\n');
}

export function buildWorkerBrief(input: {
  task: PlanTask;
  plan: Plan;
  run: string;
  repoPath: string;
  branch: string | null;
}): string {
  const { task, plan } = input;
  const others = plan.tasks
    .filter((t) => t.id !== task.id)
    .map((t) => `- \`${t.id}\`: ${t.title}`)
    .join('\n');
  const deps = task.dependsOn.length
    ? `\nThis task depends on: ${task.dependsOn.map((d) => `\`${d}\``).join(', ')}. Do any work that does not need them first, then run \`gitmoire agent wait --for ${task.dependsOn.join(',')}\` before relying on their output.\n`
    : '';
  const where = input.branch
    ? `Your branch: \`${input.branch}\` (you are in your own worktree; commit there, never switch branches)`
    : 'You are working in the shared checkout, so keep to your own files.';
  return [
    `# Task \`${task.id}\`: ${task.title}`,
    '',
    `Run: ${input.run}`,
    `Repository: ${input.repoPath}`,
    where,
    '',
    '## Overall plan',
    plan.summary.trim() || '(no summary)',
    '',
    '## Teammates',
    others || '(none)',
    deps,
    '## Your assignment',
    task.prompt.trim(),
    '',
    protocol(task.id),
    '',
    '## Rules',
    '- Need the user (question, permission, ambiguity)? Run `gitmoire agent notify --to orchestrator --status waiting "<question>"` FIRST, then ask it here.',
    '- Cannot proceed? `gitmoire agent notify --to orchestrator --status blocked "<why>"`.',
    '- Finished? Commit, then `gitmoire agent notify --to orchestrator --status done "<branch, what changed, how you verified it>"` and stop.',
    '',
  ].join('\n');
}

export function buildStartBrief(spec: StartSpec, run: string): string {
  const where = spec.worktree
    ? [
        `Your branch: \`${spec.worktree}\`. Work inside that worktree only, commit there, and never switch branches.`,
        '',
      ]
    : [];
  return [
    spec.prompt.trim(),
    '',
    ...where,
    protocol(spec.name),
    `When finished run: \`gitmoire agent notify --to orchestrator --status done "<summary>"\`. Run: ${run}.`,
    '',
  ].join('\n');
}

/** One-line prompt typed into a fresh agent; the full brief lives in a file. */
export function briefPointer(path: string): string {
  return `You were launched by gitmoire orchestration. Read ${path} and carry it out exactly.`;
}

export function formatInjection(message: Pick<OrchestraMessage, 'from' | 'kind' | 'text'>): string {
  const label =
    message.kind === 'waiting' ? 'is waiting for the user' : `reports ${message.kind.toUpperCase()}`;
  const text = message.text.trim().replace(/\s+/g, ' ');
  return `[gitmoire] ${message.from} ${label}${text ? `: ${text}` : ''}`;
}

export function agentEnv(input: {
  callsign: string;
  run: string;
  repo: string;
  cli?: { dir: string; exe: string } | null;
}): Record<string, string> {
  return {
    GITMOIRE_AGENT: input.callsign,
    GITMOIRE_RUN: input.run,
    GITMOIRE_REPO: input.repo,
    ...(input.cli ? { GITMOIRE_CLI: input.cli.exe, GITMOIRE_PATH_PREPEND: input.cli.dir } : {}),
  };
}
