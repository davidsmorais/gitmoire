import { Suspense, lazy, useEffect, useMemo, useRef } from 'react';
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels';
import { RepoTabs } from '@/components/RepoTabs';
import { CommandPalette } from '@/components/CommandPalette';
import { StatusBar } from '@/components/StatusBar';
import { lazyDialog } from '@/components/LazyDialog';
import { AgentsSidebar } from './AgentsSidebar';
import { requestNotificationPermissionOnce } from './notify';
import { sidebarVisible, useUi } from '@/features/ui/store';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { cn } from '@darkmagicstudios/design-system';

const AgentTerminal = lazy(() =>
  import('./AgentTerminal').then((m) => ({ default: m.AgentTerminal })),
);

const SettingsDialog = lazyDialog(
  () => import('@/features/settings/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
  () => useUi((s) => s.dialog === 'settings'),
);

const SIDEBAR_DEFAULT_SIZE = 18;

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
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const sidebarOpen = useUi(sidebarVisible);
  const sidebarPanel = useRef<ImperativePanelHandle>(null);
  const sidebarDragging = useRef(false);
  const showSidebarRef = useRef(sidebarOpen);
  showSidebarRef.current = sidebarOpen;

  const shortcuts = useMemo<Shortcut[]>(
    () => [
      { id: 'agents.toggleSidebar', handler: () => toggleSidebar() },
      {
        id: 'repo.settings',
        handler: () => useUi.getState().openDialog('settings', { section: 'appearance', focusSearch: true }),
      },
    ],
    [toggleSidebar],
  );
  useShortcuts(shortcuts);

  useEffect(() => {
    const panel = sidebarPanel.current;
    if (!panel) return;
    if (sidebarOpen) {
      if (panel.isCollapsed()) panel.expand(SIDEBAR_DEFAULT_SIZE);
    } else if (!panel.isCollapsed()) {
      panel.collapse();
    }
  }, [sidebarOpen]);

  useEffect(() => {
    void requestNotificationPermissionOnce();
  }, []);

  useEffect(() => {
    requestAnimationFrame(() => focusAgentsTerminalHost());
  }, []);

  const showSidebar = sidebarOpen;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <RepoTabs />
      <PanelGroup direction="horizontal" autoSaveId="gitmoire-agents-main" className="min-h-0 flex-1">
        <Panel
          ref={sidebarPanel}
          id="agents-sidebar"
          order={1}
          defaultSize={SIDEBAR_DEFAULT_SIZE}
          minSize={13}
          maxSize={30}
          collapsible
          collapsedSize={0}
          onCollapse={() => {
            if (sidebarDragging.current) {
              const ui = useUi.getState();
              if (ui.sidebarOpen && !ui.sidebarHiddenForDiff) ui.setSidebarOpen(false);
              return;
            }
            if (showSidebarRef.current) {
              requestAnimationFrame(() => {
                const panel = sidebarPanel.current;
                if (panel && showSidebarRef.current && panel.isCollapsed()) panel.expand(SIDEBAR_DEFAULT_SIZE);
              });
            }
          }}
          onExpand={() => {
            if (!sidebarDragging.current) return;
            const ui = useUi.getState();
            if (!ui.sidebarOpen && !ui.sidebarHiddenForDiff) ui.setSidebarOpen(true);
          }}
        >
          {showSidebar && <AgentsSidebar />}
        </Panel>
        <PanelResizeHandle
          className={cn('w-px bg-border-subtle', !showSidebar && 'hidden')}
          onDragging={(dragging) => {
            sidebarDragging.current = dragging;
          }}
        />
        <Panel id="agents-main" order={2} minSize={40}>
          <div className="relative flex h-full min-h-0 min-w-0 flex-col">
            <Suspense
              fallback={
                <div className="flex h-full items-center justify-center bg-background text-xs text-muted">Loading…</div>
              }
            >
              <AgentTerminal />
            </Suspense>
          </div>
        </Panel>
      </PanelGroup>
      <StatusBar />
      <CommandPalette onRefresh={async () => undefined} />
      <SettingsDialog />
    </div>
  );
}
