import { ipc } from '@/core/ipc';
import type { XtermSession } from './xterm';

export type TerminalSession = XtermSession;

export const sessions = new Map<string, TerminalSession>();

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
