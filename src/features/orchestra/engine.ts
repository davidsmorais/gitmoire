import { toast } from 'sonner';
import type { CliAgentInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { agentPaneKey, agentSessions } from '@/features/agents/sessions';
import {
  PANE_AUTO_CLOSE_MS,
  findAgentTarget,
  listRunTargets,
  type AgentTarget,
  type RunTarget,
} from '@/features/agents/panes';
import { navigateToAgents } from '@/features/agents/agentsNavigate';
import { resolveAgentStyle } from '@/features/agents/agentStyle';
import { displayTitle, useAgents, type AgentTab } from '@/features/agents/store';
import { createAgentWorktree as createWorktree } from '@/features/worktrees/createAgentWorktree';
import { releaseOrchestraWorktree } from '@/features/worktrees/worktreeCleanup';
import { sendTerminalInput } from '@/features/terminal/inputBuffer';
import { statusKey, useOrchestra, type PendingPlan } from './store';
import { launchWithPrompt } from '@/features/agents/agentLaunch';
import { agentRunId, recordAgentRunEnd, recordAgentRunStart } from '@/features/stats/agentRuns';
import { resolveChoice, type OrchestraRoles, type RoleChoice } from './roles';
import {
  ORCHESTRATOR_CALLSIGN,
  agentEnv,
  briefPointer,
  buildOrchestratorBrief,
  buildStartBrief,
  buildWorkerBrief,
  formatInjection,
  newRunId,
  parsePlan,
  parseStartSpec,
  workerBranch,
} from './prompts';
import type { OrchestraIssueRef, OrchestraMessage, Plan, PlanTask, StartSpec } from './types';

const GITMOIRE = 'gitmoire';

function repoLabel(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

function errorText(error: unknown): string {
  return (error as { message?: string })?.message ?? String(error);
}

export function findTab(run: string, callsign: string): AgentTab | undefined {
  return useAgents.getState().tabs.find((t) => t.runId === run && t.callsign === callsign);
}

export function findTarget(run: string, callsign: string): AgentTarget | null {
  return findAgentTarget(useAgents.getState().tabs, run, callsign);
}

function targetTab(target: AgentTarget): AgentTab | undefined {
  return useAgents.getState().tabs.find((t) => t.id === target.tabId);
}

function targetSessionKey(target: AgentTarget): string {
  return target.paneId ? agentPaneKey(target.tabId, target.paneId) : target.tabId;
}

const closeTimers = new Map<string, number>();

function cancelPaneClose(run: string, callsign: string): void {
  const key = `${run}:${callsign}`;
  const timer = closeTimers.get(key);
  if (timer === undefined) return;
  window.clearTimeout(timer);
  closeTimers.delete(key);
}

export function handlePaneProcessExit(tabId: string, paneId: string): void {
  const tab = useAgents.getState().tabs.find((t) => t.id === tabId);
  const spec = tab?.panes?.find((p) => p.id === paneId)?.spec;
  if (!spec?.runId || !spec.callsign) return;
  const state = useOrchestra.getState().statuses[statusKey(spec.runId, spec.callsign)]?.state;
  if (state === 'waiting' || state === 'blocked') return;
  if (state === 'done') {
    schedulePaneClose(spec.runId, spec.callsign);
    return;
  }
  cancelPaneClose(spec.runId, spec.callsign);
  recordAgentRunEnd(agentRunId(spec.runId, spec.callsign), 'cancelled');
  useOrchestra.getState().setStatus(spec.runId, spec.callsign, 'exited', 'process exited');
}

function worktreeCwdForTarget(target: AgentTarget): string | null {
  const tab = useAgents.getState().tabs.find((t) => t.id === target.tabId);
  if (!tab) return null;
  if (target.paneId) {
    const pane = tab.panes?.find((p) => p.id === target.paneId);
    return pane?.spec?.cwd ?? tab.repoPath;
  }
  return tab.repoPath;
}

function schedulePaneClose(run: string, callsign: string): void {
  const target = findTarget(run, callsign);
  if (!target) return;
  if (!targetTab(target)?.orchestrated) return;
  cancelPaneClose(run, callsign);
  const key = `${run}:${callsign}`;
  const cwd = worktreeCwdForTarget(target);
  const timer = window.setTimeout(() => {
    closeTimers.delete(key);
    const state = useOrchestra.getState().statuses[statusKey(run, callsign)]?.state;
    if (state !== 'done') return;
    const current = findTarget(run, callsign);
    if (!current) return;
    if (current.paneId) useAgents.getState().closeAgentPane(current.tabId, current.paneId);
    else useAgents.getState().closeAgent(current.tabId);
    if (cwd) void releaseOrchestraWorktree(cwd);
  }, PANE_AUTO_CLOSE_MS);
  closeTimers.set(key, timer);
}

export async function pickAgent(agentId?: string | null): Promise<CliAgentInfo | null> {
  const detected = await useAgents.getState().ensureDetected();
  if (agentId) {
    const wanted = agentId.toLowerCase();
    const match = detected.find(
      (a) => a.id.toLowerCase() === wanted || a.label.toLowerCase() === wanted,
    );
    if (match) return match;
  }
  return detected[0] ?? null;
}

interface LaunchInput {
  run: string;
  callsign: string;
  repoPath: string;
  cwd: string;
  agentId?: string | null;
  model?: string | null;
  brief: string;
  kind: string;
}

async function launchAgent(input: LaunchInput): Promise<string> {
  const agent = await pickAgent(input.agentId);
  if (!agent) {
    throw new Error(
      'No AI CLI detected. Install Claude Code, Codex, Gemini, OpenCode or Cursor Agent, then scan again.',
    );
  }
  const briefPath = await ipc.orchestraWriteFile(input.run, input.callsign, input.brief);
  const cli = await ipc.orchestraCliEnv().catch(() => null);
  const style = resolveAgentStyle(agent.id, useSettings.getState().builtinAgents[agent.id]);
  const { args, initialPrompt } = launchWithPrompt(
    agent.id,
    input.model,
    agent.version,
    briefPointer(briefPath),
  );
  const launch = {
    name: input.callsign,
    program: agent.path,
    args,
    commandId: `detected:${agent.id}`,
    color: style.color,
    icon: style.icon,
    ...(style.avatar ? { avatar: style.avatar } : {}),
    callsign: input.callsign,
    runId: input.run,
    env: agentEnv({ callsign: input.callsign, run: input.run, repo: input.repoPath, cli }),
    orchestrated: true,
    ...(initialPrompt ? { initialPrompt } : {}),
  };
  cancelPaneClose(input.run, input.callsign);
  const host =
    input.callsign === ORCHESTRATOR_CALLSIGN ? undefined : findTab(input.run, ORCHESTRATOR_CALLSIGN);
  const paneId = host ? useAgents.getState().openAgentPane(host.id, input.cwd, launch) : null;
  const tabId = host && paneId ? host.id : useAgents.getState().openAgent(input.cwd, launch);
  useOrchestra.getState().setStatus(input.run, input.callsign, 'running');
  recordAgentRunStart({
    id: agentRunId(input.run, input.callsign),
    agent: agent.id,
    repo: input.repoPath,
    kind: input.kind,
  });
  return tabId;
}

export interface OrchestratorInput {
  task: string;
  repoPath: string;
  roles: OrchestraRoles;
  installSkill: boolean;
  /** Issue the task was built from, when the user picked one. */
  issue?: OrchestraIssueRef | null;
  /** When set, the orchestrator (and its run) lives in a fresh worktree on this branch. */
  worktreeBranch?: string | null;
  /** Branch or revision the worktree branch starts from; null keeps the current HEAD. */
  worktreeBase?: string | null;
}

export function rolesForRun(run: string): OrchestraRoles {
  return useOrchestra.getState().runs[run]?.roles ?? useSettings.getState().orchestraRoles;
}

function roleChoice(
  run: string,
  role: keyof OrchestraRoles,
  override?: { agent?: string | null; model?: string | null },
): RoleChoice {
  return resolveChoice(rolesForRun(run)[role], override);
}

/** A configured orchestrator wins; otherwise the planner role keeps older setups running. */
function orchestratorChoice(
  run: string,
  override?: { agent?: string | null; model?: string | null },
): RoleChoice {
  const configured = rolesForRun(run).orchestrator;
  if (configured?.agent || configured?.model) return resolveChoice(configured, override);
  return roleChoice(run, 'planner', override);
}

async function agentWorktree(repo: string, branch?: string | null): Promise<string> {
  if (!branch) return repo;
  const existing = await ipc.worktrees(repo, false).catch(() => []);
  const held = existing.find((w) => w.branch === branch && !w.isMissing);
  if (held) return held.path;
  return createWorktree(repo, branch);
}

function startChoice(run: string, spec: StartSpec): RoleChoice {
  const override = { agent: spec.agent, model: spec.model };
  if (!spec.role) return roleChoice(run, 'developer', override);
  if (spec.role === 'orchestrator') return orchestratorChoice(run, override);
  return roleChoice(run, spec.role, override);
}

export async function startOrchestrator(input: OrchestratorInput): Promise<string> {
  const repoPath = input.worktreeBranch
    ? await createWorktree(input.repoPath, input.worktreeBranch, input.worktreeBase ?? null)
    : input.repoPath;
  const run = newRunId();
  if (input.installSkill) {
    try {
      await ipc.orchestraInstallSkill();
    } catch (error) {
      toast.warning(`Could not install the orchestration skill: ${errorText(error)}`);
    }
  }
  useOrchestra.getState().addRun({
    id: run,
    task: input.task,
    repoPath,
    createdAt: Date.now(),
    workers: [],
    roles: input.roles,
  });
  const orchestrator = orchestratorChoice(run);
  await launchAgent({
    run,
    callsign: ORCHESTRATOR_CALLSIGN,
    repoPath,
    cwd: repoPath,
    agentId: orchestrator.agent,
    model: orchestrator.model,
    brief: buildOrchestratorBrief({ task: input.task, run, repoPath, issue: input.issue ?? null }),
    kind: 'orchestrator',
  });
  navigateToAgents();
  return run;
}

async function reply(
  run: string,
  from: string,
  to: string,
  kind: OrchestraMessage['kind'],
  text: string,
  data?: unknown,
): Promise<void> {
  try {
    await ipc.orchestraSend({ run, from, to, kind, text, data });
  } catch {}
}

async function startFromMessage(message: OrchestraMessage): Promise<void> {
  const spec: StartSpec | null = parseStartSpec(message);
  if (!spec) return;
  try {
    const cwd = await agentWorktree(spec.repo, spec.worktree);
    const choice = startChoice(message.run, spec);
    await launchAgent({
      run: message.run,
      callsign: spec.name,
      repoPath: cwd,
      cwd,
      agentId: choice.agent,
      model: choice.model,
      brief: buildStartBrief(spec, message.run),
      kind: spec.role ?? 'worker',
    });
    toast.success(`Agent ${spec.name} started`, { description: repoLabel(cwd) });
  } catch (error) {
    toast.error(`Could not start ${spec.name}: ${errorText(error)}`);
    await reply(message.run, spec.name, message.from, 'blocked', `could not start: ${errorText(error)}`);
  }
}

function planRepoPath(run: string): string | null {
  return (
    useOrchestra.getState().runs[run]?.repoPath ??
    useAgents.getState().tabs.find((t) => t.runId === run)?.repoPath ??
    useAgents.getState().launchPath
  );
}

async function receivePlan(message: OrchestraMessage): Promise<void> {
  const plan = parsePlan(message.data);
  const repoPath = planRepoPath(message.run);
  if (!plan || !repoPath) {
    await reply(
      message.run,
      GITMOIRE,
      message.from,
      'plan-decision',
      'rejected: the battleplan could not be read',
      { planId: message.id, approved: false },
    );
    return;
  }
  useOrchestra.getState().addPlan({
    messageId: message.id,
    run: message.run,
    from: message.from,
    plan: { ...plan, summary: plan.summary || message.text },
    repoPath,
  });
  navigateToAgents();
  useUi.getState().openDialog('battleplan');
  notifyUser('Battleplan ready', `${message.from} wants approval to deploy ${plan.tasks.length} agents`, message.id);
}

export async function rejectPlan(pending: PendingPlan, feedback: string): Promise<void> {
  useOrchestra.getState().resolvePlan(pending.messageId);
  const note = feedback.trim();
  await reply(
    pending.run,
    GITMOIRE,
    pending.from,
    'plan-decision',
    note ? `rejected: ${note}` : 'rejected: revise the plan and submit again',
    { planId: pending.messageId, approved: false },
  );
}

export async function approvePlan(pending: PendingPlan, plan: Plan): Promise<string[]> {
  useOrchestra.getState().resolvePlan(pending.messageId);
  const started: string[] = [];
  const failed: string[] = [];
  const orchestratorTab = findTab(pending.run, pending.from);
  for (const task of plan.tasks) {
    try {
      await deployTask(pending, plan, task);
      started.push(task.id);
    } catch (error) {
      failed.push(`${task.id} (${errorText(error)})`);
      toast.error(`Could not start ${task.id}: ${errorText(error)}`);
    }
  }
  useOrchestra.getState().setWorkers(pending.run, started);
  if (orchestratorTab) useAgents.getState().setActive(orchestratorTab.id);
  const parts = [`approved: started ${started.length ? started.join(', ') : 'no workers'}`];
  if (failed.length) parts.push(`failed to start: ${failed.join('; ')}`);
  await reply(pending.run, GITMOIRE, pending.from, 'plan-decision', parts.join('. '), {
    planId: pending.messageId,
    approved: started.length > 0,
    workers: started,
    failed,
  });
  return started;
}

async function deployTask(pending: PendingPlan, plan: Plan, task: PlanTask): Promise<void> {
  const branch = task.isolated ? workerBranch(pending.run, task) : null;
  const cwd = await agentWorktree(pending.repoPath, branch);
  const choice = roleChoice(pending.run, 'developer', { agent: task.agent, model: task.model });
  await launchAgent({
    run: pending.run,
    callsign: task.id,
    repoPath: cwd,
    cwd,
    agentId: choice.agent,
    model: choice.model,
    brief: buildWorkerBrief({ task, plan, run: pending.run, repoPath: cwd, branch }),
    kind: 'developer',
  });
}

function notifyUser(title: string, body: string, id: string, tone: 'info' | 'success' = 'info'): void {
  if (tone === 'success') toast.success(title, { description: body, id });
  else toast.info(title, { description: body, id });
  if (typeof Notification !== 'undefined' && document.hidden && Notification.permission === 'granted') {
    try {
      new Notification(title, { body });
    } catch {}
  }
}

function wakeTargets(message: OrchestraMessage): RunTarget[] {
  const targets = listRunTargets(useAgents.getState().tabs, message.run);
  if (message.to === 'all') return targets.filter((t) => t.callsign !== message.from);
  return targets.filter((t) => t.callsign === message.to);
}

function injectInto(target: AgentTarget, text: string): void {
  const session = agentSessions.get(targetSessionKey(target));
  if (!session || session.killed || session.exited) return;
  sendTerminalInput(session, `${text}\r`);
}

function handleStatus(message: OrchestraMessage): void {
  const kind = message.kind;
  if (kind !== 'done' && kind !== 'waiting' && kind !== 'blocked' && kind !== 'info') return;
  const state = kind === 'info' ? 'running' : kind;
  useOrchestra.getState().setStatus(message.run, message.from, state, message.text);
  const target = findTarget(message.run, message.from);
  const where = target ? targetTab(target) : undefined;
  const label = where ? displayTitle(where) : message.from;
  const body = `${label}${where ? ` — ${repoLabel(where.repoPath)}` : ''}${message.text ? `: ${message.text}` : ''}`;
  if (kind === 'waiting') {
    if (where) useAgents.getState().markNeedsAttention(where.id);
    notifyUser('Agent is waiting for you', body, message.id);
  }
  if (kind === 'done') {
    recordAgentRunEnd(agentRunId(message.run, message.from), 'finished');
    schedulePaneClose(message.run, message.from);
  } else cancelPaneClose(message.run, message.from);
  if (kind === 'blocked') recordAgentRunEnd(agentRunId(message.run, message.from), 'failed');
  if (kind === 'blocked') notifyUser('Agent is blocked', body, message.id);
  if (kind === 'done') notifyUser('Agent finished its task', body, message.id, 'success');
  if (message.wake || (kind === 'done' && message.to === ORCHESTRATOR_CALLSIGN)) {
    const line = formatInjection(message);
    for (const t of wakeTargets(message)) injectInto(t, line);
  }
}

export function handleOrchestraMessage(message: OrchestraMessage): void {
  if (!useOrchestra.getState().record(message)) return;
  switch (message.kind) {
    case 'start':
      void startFromMessage(message);
      break;
    case 'plan':
      void receivePlan(message);
      break;
    case 'plan-decision':
      break;
    default:
      handleStatus(message);
  }
}
