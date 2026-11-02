import { ipc } from '@/core/ipc';
import type { XtermSession } from './xterm';

export type TerminalSession = XtermSession;

export const sessions = new Map<string, TerminalSession>();

export const terminalPanes = new Map<string, string[]>();

export function paneKeyFor(repoPath: string, paneId: string): string {
  return `${repoPath}::${paneId}`;
}

export function panesForRepo(repoPath: string): string[] {
  const panes = terminalPanes.get(repoPath);
  if (panes && panes.length > 0) return panes;
  const initial = ['main'];
  terminalPanes.set(repoPath, initial);
  return initial;
}

export function setPanesForRepo(repoPath: string, panes: string[]): void {
  terminalPanes.set(repoPath, panes);
}

export function killTerminalSession(path: string): void {
  const session = sessions.get(path);
  if (!session) return;
  sessions.delete(path);
  session.killed = true;
  session.unlisteners.forEach((fn) => fn());
  if (session.termId !== null) void ipc.termKill(session.termId);
  session.terminal.dispose();
  session.container.remove();
}

export function killTerminalPane(repoPath: string, paneId: string): void {
  killTerminalSession(paneKeyFor(repoPath, paneId));
}

export type TerminalSpawnRequest = {
  cwd: string;
  program: string;
  args: string[];
};

const pendingSpawns = new Map<string, TerminalSpawnRequest>();

export function stageTerminalSpawn(repoPath: string, paneId: string, request: TerminalSpawnRequest): void {
  pendingSpawns.set(paneKeyFor(repoPath, paneId), request);
}

export function takeTerminalSpawn(repoPath: string, paneId: string): TerminalSpawnRequest | undefined {
  const key = paneKeyFor(repoPath, paneId);
  const request = pendingSpawns.get(key);
  pendingSpawns.delete(key);
  return request;
}

let queuedTerminalTab: { repoPath: string; request: TerminalSpawnRequest } | null = null;

export function queueTerminalTab(repoPath: string, request: TerminalSpawnRequest): void {
  queuedTerminalTab = { repoPath, request };
}

export function drainQueuedTerminalTab(repoPath: string): TerminalSpawnRequest | null {
  if (!queuedTerminalTab || queuedTerminalTab.repoPath !== repoPath) return null;
  const request = queuedTerminalTab.request;
  queuedTerminalTab = null;
  return request;
}

export const terminalSplitAction = { current: null as (() => void) | null };
export const terminalOpenTabAction = { current: null as ((repoPath: string, request: TerminalSpawnRequest) => void) | null };
export const terminalClosePaneAction = { current: null as (() => boolean) | null };
export const terminalFocusPaneAction = { current: null as ((direction: 1 | -1) => void) | null };
