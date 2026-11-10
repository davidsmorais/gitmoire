import { toast } from 'sonner';
import { AGENT_ATTENTION, AGENT_FINISHED } from '@/shared/copy';
import { useAgents, type AgentTab } from './store';

function repoLabel(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

export function notifyAgentAttention(
  tab: AgentTab,
  opts: { activeOnAgents: boolean; detail?: string },
): void {
  const windowFocused = typeof document !== 'undefined' && document.hasFocus();
  if (opts.activeOnAgents && windowFocused) return;
  const where = repoLabel(tab.repoPath);
  const body = opts.detail ? `${tab.name} — ${where}: ${opts.detail}` : `${tab.name} — ${where}`;
  toast.info(AGENT_ATTENTION.title, { description: body });
  if (typeof Notification !== 'undefined' && document.hidden && Notification.permission === 'granted') {
    try {
      new Notification(AGENT_ATTENTION.title, { body });
    } catch {}
  }
}

export function raiseAgentAttention(
  tabId: string,
  opts: { activeOnAgents: boolean; detail?: string },
): void {
  const store = useAgents.getState();
  const tab = store.tabs.find((t) => t.id === tabId);
  if (!tab || tab.status === 'attention' || tab.status === 'exited') return;
  store.markNeedsAttention(tabId);
  notifyAgentAttention(tab, opts);
}

export function notifyAgentFinished(tab: AgentTab, opts: { activeOnAgents: boolean }): void {
  const windowFocused = typeof document !== 'undefined' && document.hasFocus();
  if (opts.activeOnAgents && windowFocused) return;
  const where = repoLabel(tab.repoPath);
  const body = `${tab.name} — ${where}`;
  toast.success(AGENT_FINISHED.title, { description: body });
  if (typeof Notification !== 'undefined' && document.hidden && Notification.permission === 'granted') {
    try {
      new Notification(AGENT_FINISHED.title, { body });
    } catch {}
  }
}

export async function requestNotificationPermissionOnce(): Promise<void> {
  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== 'default') return;
  try {
    await Notification.requestPermission();
  } catch {}
}
