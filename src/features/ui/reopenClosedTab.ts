import { toast } from 'sonner';
import { useUi } from './store';
import { useClosedTabs, type ClosedTabEntry } from './closedTabs';
import { useRepo } from '@/features/repository/store';
import { navigateToRepo } from '@/features/repository/repoNavigate';
import { useTerminalDock } from '@/features/terminal/store';
import { dockPaneSelectAction } from '@/features/terminal/sessions';
import { useAgents } from '@/features/agents/store';
import { navigateToAgents } from '@/features/agents/agentsNavigate';
import { EMPTY, errorMessage } from '@/shared/copy';

function isApplicable(
  entry: ClosedTabEntry,
  pathname: string,
  currentRepoPath: string | null,
  launchPath: string | null,
): boolean {
  switch (entry.kind) {
    case 'center':
      return (
        pathname === '/repo' &&
        currentRepoPath !== null &&
        (entry.repoPath === null || entry.repoPath === currentRepoPath)
      );
    case 'dockTerminal':
      if (pathname === '/repo') return currentRepoPath !== null && entry.repoPath === currentRepoPath;
      if (pathname === '/agents') return launchPath !== null && entry.repoPath === launchPath;
      return false;
    case 'agent':
      return pathname !== '/repo';
    case 'repo':
      return true;
  }
}

function reopenCenter(entry: Extract<ClosedTabEntry, { kind: 'center' }>): void {
  const ui = useUi.getState();
  const tab = entry.tab;
  if (ui.centerTabs.some((t) => t.id === tab.id)) {
    ui.setActiveCenterTab(tab.id);
    return;
  }
  if (tab.kind === 'editor' && tab.file) ui.openEditorTab(tab.file);
  else if (tab.kind === 'diff' && tab.target) ui.openDiffTab({ ...tab.target });
  else if (tab.kind === 'history' && tab.file) ui.openHistoryTab(tab.file, entry.preset);
  else return;
  const tabs = useUi.getState().centerTabs;
  if (entry.index < tabs.length - 1) {
    const target = tabs[entry.index];
    if (target && target.id !== tab.id) useUi.getState().moveCenterTab(tab.id, target.id);
  }
}

function reopenDockTerminal(
  entry: Extract<ClosedTabEntry, { kind: 'dockTerminal' }>,
  pathname: string,
): void {
  const dock = useTerminalDock.getState();
  dock.ensureRepo(entry.repoPath);
  const paneId = dock.addPane(
    entry.repoPath,
    entry.spawn ? { program: entry.spawn.program, cwd: entry.spawn.cwd, args: [] } : undefined,
  );
  if (pathname === '/repo') {
    if (!useUi.getState().terminalOpen) useUi.getState().toggleTerminal();
  } else if (pathname === '/agents') {
    dockPaneSelectAction.current?.(entry.repoPath, paneId);
  }
}

async function reopenRepo(entry: Extract<ClosedTabEntry, { kind: 'repo' }>): Promise<boolean> {
  const repo = useRepo.getState();
  if (repo.repo?.path === entry.path) {
    navigateToRepo();
    return true;
  }
  try {
    await repo.open(entry.path);
  } catch (error) {
    useClosedTabs.getState().push({ kind: 'repo', path: entry.path, index: entry.index });
    toast.error(`Could not open: ${errorMessage(error)}`);
    return false;
  }
  navigateToRepo();
  const ui = useUi.getState();
  const tabs = ui.repoTabs;
  const currentIndex = tabs.indexOf(entry.path);
  if (currentIndex >= 0 && entry.index < tabs.length - 1) {
    const target = tabs[Math.min(entry.index, tabs.length - 1)];
    if (target && target !== entry.path) ui.moveRepoTab(entry.path, target);
  }
  return true;
}

export async function reopenLastClosedTab(pathname: string): Promise<boolean> {
  const currentRepoPath = useRepo.getState().repo?.path ?? null;
  const launchPath = useAgents.getState().launchPath;
  const entry = useClosedTabs
    .getState()
    .take((candidate) => isApplicable(candidate, pathname, currentRepoPath, launchPath));
  if (!entry) {
    toast.info(EMPTY.closedTabs);
    return false;
  }
  switch (entry.kind) {
    case 'center':
      reopenCenter(entry);
      return true;
    case 'dockTerminal':
      reopenDockTerminal(entry, pathname);
      return true;
    case 'agent':
      useAgents.getState().resumeRecent(entry.recent.repoPath, entry.recent);
      if (pathname !== '/agents') navigateToAgents();
      return true;
    case 'repo':
      return reopenRepo(entry);
  }
}
