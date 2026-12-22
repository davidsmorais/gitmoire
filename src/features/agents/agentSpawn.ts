import { ipc, isTauri, listen } from '@/core/ipc';
import { flushTerminalInput } from '@/features/terminal/inputBuffer';
import { hookFamily, notifyArgsFor } from './notifyHooks';
import { raiseAgentAttention } from './notify';
import { useAgents } from './store';
import {
  freshOpenCodeRestartState,
  isOpenCodeProgram,
  OpenCodeOutputTail,
  OPENCODE_EXIT_EPILOGUE_GRACE_MS,
  opencodeSelfUpdateExitSignal,
  planOpenCodeAutoRestart,
  type OpenCodeRestartState,
} from './opencodeSelfUpdate';
import type { AgentSession } from './sessions';
import { handlePaneProcessExit } from '@/features/orchestra/engine';

export { isOpenCodeProgram } from './opencodeSelfUpdate';

export interface AgentSpawnSpec {
  tabId: string;
  paneId: string | null;
  name: string;
  program: string;
  args: string[];
  env?: Record<string, string>;
  initialPrompt?: string;
}

interface OpenCodeSessionMeta {
  tail: OpenCodeOutputTail;
  restart: OpenCodeRestartState;
  onGraceData: (() => void) | null;
}

const opencodeMeta = new WeakMap<AgentSession, OpenCodeSessionMeta>();

const terminalHooksInstalled = new WeakSet<AgentSession>();

function metaFor(session: AgentSession, program: string): OpenCodeSessionMeta | null {
  if (!isOpenCodeProgram(program)) return null;
  let meta = opencodeMeta.get(session);
  if (!meta) {
    meta = {
      tail: new OpenCodeOutputTail(),
      restart: freshOpenCodeRestartState(),
      onGraceData: null,
    };
    opencodeMeta.set(session, meta);
  }
  return meta;
}

function cleanTitle(raw: string, program: string): string | null {
  const stripped = raw.replace(/^[^\p{L}\p{N}]+/u, '').trim();
  if (stripped.length < 2) return null;
  const programName = program.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() ?? '';
  const lower = stripped.toLowerCase();
  if (lower === 'claude code' || lower === programName) return null;
  return stripped.slice(0, 80);
}

async function agentEnvForSpawn(
  env?: Record<string, string>,
): Promise<Record<string, string> | undefined> {
  if (!env?.GITMOIRE_AGENT || env.GITMOIRE_CLI || !isTauri()) return env;
  const cli = await ipc.orchestraCliEnv().catch(() => null);
  if (!cli) return env;
  return { ...env, GITMOIRE_CLI: cli.exe, GITMOIRE_PATH_PREPEND: cli.dir };
}

function markAgentExited(tab: AgentSpawnSpec): void {
  if (tab.paneId) {
    useAgents.getState().markPaneExited(tab.tabId, tab.paneId);
    handlePaneProcessExit(tab.tabId, tab.paneId);
  } else {
    useAgents.getState().markExited(tab.tabId);
  }
}

function clearOpenCodeGrace(meta: OpenCodeSessionMeta | null): void {
  if (!meta) return;
  meta.onGraceData = null;
}

async function detachAgentTerm(session: AgentSession): Promise<void> {
  const meta = opencodeMeta.get(session);
  clearOpenCodeGrace(meta ?? null);
  for (const fn of session.unlisteners) fn();
  session.unlisteners = [];
  if (session.termId !== null) {
    const id = session.termId;
    session.termId = null;
    await ipc.termKill(id).catch(() => null);
  }
  session.send = null;
}

function ensureAgentTerminalHooks(session: AgentSession, tab: AgentSpawnSpec): void {
  if (!isTauri() || terminalHooksInstalled.has(session)) return;
  terminalHooksInstalled.add(session);
  const { terminal } = session;
  terminal.onBell(() => {
    raiseAgentAttention(tab.tabId, { activeOnAgents: useAgents.getState().activeId === tab.tabId });
  });
  terminal.onTitleChange((raw) => {
    if (tab.paneId) return;
    const title = cleanTitle(raw, tab.program);
    if (title) useAgents.getState().setAutoTitle(tab.tabId, title);
  });
  terminal.onResize(({ cols, rows }) => {
    const id = session.termId;
    if (id !== null) void ipc.termResize(id, cols, rows);
  });
}

export function spawnAgent(session: AgentSession, repoPath: string, tab: AgentSpawnSpec): void {
  ensureAgentTerminalHooks(session, tab);
  void startAgentProcess(session, repoPath, tab, { deliverInitialPrompt: true });
}

async function finishAgentExit(
  session: AgentSession,
  repoPath: string,
  tab: AgentSpawnSpec,
  termId: number,
  opencode: OpenCodeSessionMeta,
): Promise<void> {
  if (session.killed || session.termId !== termId) return;
  clearOpenCodeGrace(opencode);

  const signal = opencodeSelfUpdateExitSignal(opencode.tail.snapshotForSignal());
  const now = Date.now();
  const plan = planOpenCodeAutoRestart(opencode.restart, signal, now);
  opencode.restart = plan.state;

  if (plan.restart) {
    session.terminal.writeln('\r\n[OpenCode updated, restarting]\r\n');
    await detachAgentTerm(session);
    await startAgentProcess(session, repoPath, tab, { deliverInitialPrompt: false });
    return;
  }

  markAgentExited(tab);
}

function waitForOpenCodeEpilogue(
  session: AgentSession,
  termId: number,
  opencode: OpenCodeSessionMeta,
): Promise<void> {
  if (opencodeSelfUpdateExitSignal(opencode.tail.snapshotForSignal())) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      opencode.onGraceData = null;
      clearTimeout(timer);
      resolve();
    };
    const check = () => {
      if (session.killed || session.termId !== termId) {
        finish();
        return;
      }
      if (opencodeSelfUpdateExitSignal(opencode.tail.snapshotForSignal())) {
        finish();
      }
    };
    opencode.onGraceData = check;
    const timer = window.setTimeout(finish, OPENCODE_EXIT_EPILOGUE_GRACE_MS);
    session.unlisteners.push(() => {
      window.clearTimeout(timer);
      finish();
    });
    check();
  });
}

async function handleAgentExit(
  session: AgentSession,
  repoPath: string,
  tab: AgentSpawnSpec,
  termId: number,
  opencode: OpenCodeSessionMeta | null,
): Promise<void> {
  if (session.killed || session.termId !== termId) return;

  if (!opencode) {
    markAgentExited(tab);
    return;
  }

  await waitForOpenCodeEpilogue(session, termId, opencode);
  await finishAgentExit(session, repoPath, tab, termId, opencode);
}

async function startAgentProcess(
  session: AgentSession,
  repoPath: string,
  tab: AgentSpawnSpec,
  opts: { deliverInitialPrompt: boolean },
): Promise<void> {
  const { terminal } = session;
  const opencode = metaFor(session, tab.program);
  if (opencode) {
    opencode.tail = new OpenCodeOutputTail();
    if (opts.deliverInitialPrompt) {
      opencode.restart = freshOpenCodeRestartState();
    }
  }

  const pendingPrompt =
    opts.deliverInitialPrompt && tab.initialPrompt ? tab.initialPrompt : null;
  if (pendingPrompt) useAgents.getState().consumeInitialPrompt(tab.tabId, tab.paneId);

  if (!isTauri()) {
    terminal.writeln(`gitmoire demo — ${tab.name} agent terminal.`);
    if (pendingPrompt) terminal.writeln(pendingPrompt);
    terminal.write('$ ');
    session.send = (data) => {
      if (data === '\r') terminal.write('\r\n$ ');
      else if (data === '\x7f') terminal.write('\b \b');
      else terminal.write(data);
    };
    flushTerminalInput(session);
    return;
  }

  try {
    if (isOpenCodeProgram(tab.program)) {
      await ipc.orchestraInstallOpenCodePlugin().catch(() => null);
    }
    const env = await agentEnvForSpawn(tab.env);
    if (hookFamily(tab.program) === 'cursor') {
      await ipc.orchestraInstallCursorHooks().catch(() => null);
    }
    const args = [...(tab.args ?? []), ...notifyArgsFor(tab.program, tab.args ?? [], env)];
    const id = await ipc.termCreate(repoPath, terminal.cols, terminal.rows, tab.program, args, env);
    if (session.killed) {
      void ipc.termKill(id);
      return;
    }
    session.termId = id;
    session.exited = false;
    session.send = (data) => void ipc.termWrite(id, data);
    flushTerminalInput(session);

    const dataUnlisten = await listen(`term-data-${id}`, (payload) => {
      const data = (payload as { data: string }).data;
      opencode?.tail.append(data);
      opencode?.onGraceData?.();
      terminal.write(data);
    });
    if (session.killed) {
      dataUnlisten();
      return;
    }
    session.unlisteners.push(dataUnlisten);

    if (pendingPrompt) {
      let pasted = false;
      const pastePrompt = () => {
        if (pasted || session.killed || session.termId !== id) return;
        pasted = true;
        void ipc.termWrite(id, pendingPrompt);
      };
      const firstOutputUnlisten = await listen(`term-data-${id}`, () => {
        firstOutputUnlisten();
        window.setTimeout(pastePrompt, 1200);
      });
      if (session.killed) {
        firstOutputUnlisten();
        return;
      }
      if (!pasted) session.unlisteners.push(firstOutputUnlisten);
      window.setTimeout(pastePrompt, 5000);
    }

    const exitUnlisten = await listen(`term-exit-${id}`, () => {
      void handleAgentExit(session, repoPath, tab, id, opencode);
    });
    if (session.killed) {
      exitUnlisten();
      return;
    }
    session.unlisteners.push(exitUnlisten);
  } catch (error) {
    if (session.killed) return;
    session.exited = true;
    terminal.writeln(
      `\r\n[could not start ${tab.name}: ${(error as { message?: string }).message ?? error}]`,
    );
    if (!opts.deliverInitialPrompt) {
      markAgentExited(tab);
    }
    raiseAgentAttention(tab.tabId, { activeOnAgents: false });
  }
}
