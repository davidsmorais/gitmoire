import { Suspense, lazy, useEffect } from 'react';
import { RepoTabs } from '@/components/RepoTabs';
import { CommandPalette } from '@/components/CommandPalette';
import { StatusBar } from '@/components/StatusBar';
import { AgentsSidebar } from './AgentsSidebar';
import { requestNotificationPermissionOnce } from './notify';

const AgentTerminal = lazy(() =>
  import('./AgentTerminal').then((m) => ({ default: m.AgentTerminal })),
);

function focusAgentsTerminalHost(): void {
  const ta = document.querySelector(
    '[data-agents-terminal-host] .xterm-helper-textarea',
  ) as HTMLElement | null;
  if (ta) {
    ta.focus();
    return;
  }
  const host = document.querySelector('[data-agents-terminal-host]') as HTMLElement | null;
  host?.focus();
}

export function AgentsPage() {
  useEffect(() => {
    void requestNotificationPermissionOnce();
  }, []);

  useEffect(() => {
    requestAnimationFrame(() => focusAgentsTerminalHost());
  }, []);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <RepoTabs />
      <div className="flex min-h-0 flex-1">
        <AgentsSidebar />
        <div className="relative min-h-0 min-w-0 flex-1">
          <Suspense
            fallback={<div className="flex h-full items-center justify-center bg-background text-xs text-muted">Loading…</div>}
          >
            <AgentTerminal />
          </Suspense>
        </div>
      </div>
      <StatusBar />
      <CommandPalette onRefresh={async () => undefined} />
    </div>
  );
}
