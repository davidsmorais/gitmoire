import { ipc } from '@/core/ipc';
import type { XtermSession } from '@/features/terminal/xterm';

export type AgentSession = XtermSession;

export const agentSessions = new Map<string, AgentSession>();

export function agentPaneKey(tabId: string, paneId: string): string {
  return `${tabId}::${paneId}`;
}

export function killAgentSession(id: string): void {
  const session = agentSessions.get(id);
  if (!session) return;
  agentSessions.delete(id);
  session.killed = true;
  session.unlisteners.forEach((fn) => fn());
  if (session.termId !== null) void ipc.termKill(session.termId);
  session.terminal.dispose();
  session.container.remove();
}
