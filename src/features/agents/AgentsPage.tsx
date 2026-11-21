import { Suspense, lazy, useCallback, useEffect, useMemo, useRef } from 'react';
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels';
import { toast } from 'sonner';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { RepoTabs } from '@/components/RepoTabs';
import { CommandPalette } from '@/components/CommandPalette';
import { StatusBar } from '@/components/StatusBar';
import { lazyDialog } from '@/components/LazyDialog';
import { AgentsSidebar } from './AgentsSidebar';
import { AgentFilePreview } from './AgentFilePreview';
import { useAgentsFilePreview } from './filePreview';
import { requestNotificationPermissionOnce } from './notify';
import { refreshWorkingStat } from './useWorkingStat';
import { sidebarVisible, useUi, type PaletteMode } from '@/features/ui/store';
import { useRepo } from '@/features/repository/store';
import { useAgents } from './store';
import { openAgentsShell } from './openAgentsShell';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { Button, Hint, cn } from '@darkmagicstudios/design-system';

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
  const paletteOpen = useUi((s) => s.paletteOpen);
  const launchPath = useAgents((s) => s.launchPath);
  const preview = useAgentsFilePreview((s) => s.target);
  const closePreview = useAgentsFilePreview((s) => s.close);
  const sidebarPanel = useRef<ImperativePanelHandle>(null);
  const sidebarDragging = useRef(false);
  const showSidebarRef = useRef(sidebarOpen);
  showSidebarRef.current = sidebarOpen;

  const openPaletteForRepo = useCallback((mode: PaletteMode = 'commands') => {
    const target = useAgents.getState().launchPath;
    const ui = useUi.getState();
    if (!target) {
      ui.openPalette(mode);
      return;
    }
    const repo = useRepo.getState();
    if (repo.repo?.path === target) {
      ui.openPalette(mode);
      return;
    }
    void repo
      .open(target)
      .then(() => useUi.getState().openPalette(mode))
      .catch((error) =>
        toast.error(`Could not open repository: ${(error as { message?: string }).message ?? error}`),
      );
  }, []);

  const refreshAgents = useCallback(async () => {
    const state = useRepo.getState();
    if (!state.repo) return;
    await state.refresh();
    void refreshWorkingStat(state.repo.path);
  }, []);

  const shortcuts = useMemo<Shortcut[]>(
    () => [
      { id: 'agents.toggleSidebar', handler: () => toggleSidebar() },
      { id: 'repo.palette', handler: () => openPaletteForRepo() },
      { id: 'repo.quickCommits', handler: () => openPaletteForRepo('quickCommits') },
      {
        id: 'repo.settings',
        handler: () => useUi.getState().openDialog('settings', { section: 'appearance', focusSearch: true }),
      },
      { id: 'agents.newTab', allowInInput: true, handler: () => useAgents.getState().openNewTabPage() },
      { id: 'agents.newTerminal', allowInInput: true, handler: () => openAgentsShell(useAgents.getState().launchPath) },
    ],
    [toggleSidebar, openPaletteForRepo],
  );
  useShortcuts(shortcuts);

  useEffect(() => {
    if (!paletteOpen) return;
    const target = useAgents.getState().launchPath;
    if (!target) return;
    const state = useRepo.getState();
    if (state.repo?.path === target) return;
    void state.open(target).catch(() => undefined);
  }, [paletteOpen]);

  useEffect(() => {
    const target = useAgentsFilePreview.getState().target;
    if (target && target.repoPath !== launchPath) useAgentsFilePreview.getState().close();
  }, [launchPath]);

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
      <div className="flex min-h-0 flex-1">
        <div className="flex w-8 shrink-0 flex-col items-center border-r border-border-subtle bg-surface/40 pt-1.5">
          <Hint label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'} side="right">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
              aria-pressed={sidebarOpen}
              onClick={toggleSidebar}
            >
              {sidebarOpen ? (
                <PanelLeftClose className="size-4" />
              ) : (
                <PanelLeftOpen className="size-4" />
              )}
            </Button>
          </Hint>
        </div>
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
            <PanelGroup direction="horizontal" autoSaveId="gitmoire-agents-preview">
              <Panel id="agents-terminal" order={1} minSize={30}>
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
              {preview && (
                <>
                  <PanelResizeHandle className="w-px bg-border-subtle" />
                  <Panel id="agents-preview" order={2} defaultSize={45} minSize={22} maxSize={75}>
                    <AgentFilePreview
                      key={`${preview.repoPath}:${preview.file}`}
                      target={preview}
                      onClose={closePreview}
                    />
                  </Panel>
                </>
              )}
            </PanelGroup>
          </Panel>
        </PanelGroup>
      </div>
      <StatusBar />
      <CommandPalette onRefresh={refreshAgents} targetPath={launchPath} />
      <SettingsDialog />
    </div>
  );
}
