import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ipc } from '@/core/ipc';
import { useUi } from '@/features/ui/store';
import { useClosedTabs } from '@/features/ui/closedTabs';
import { reopenLastClosedTab } from '@/features/ui/reopenClosedTab';
import { useRepo } from '@/features/repository/store';
import { useTerminalDock } from '@/features/terminal/store';
import { dockPaneSelectAction } from '@/features/terminal/sessions';
import { useAgents } from '@/features/agents/store';
import { KEYMAP } from '@/shared/keymap';

vi.mock('sonner', () => ({
  toast: { info: vi.fn(), error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

async function setCurrentRepo(path: string): Promise<void> {
  const repo = await ipc.repoInfo(path);
  useRepo.setState({ repo });
}

function resetStores(): void {
  useUi.getState().closeAllCenterTabs();
  useUi.setState({ terminalOpen: false, repoTabs: [] });
  useClosedTabs.getState().clear();
  useClosedTabs.getState().setContextRepoPath(null);
  useTerminalDock.setState({ panesByRepo: {}, activePaneByRepo: {}, spawnByPane: {} });
  useAgents.setState({ tabs: [], activeId: null, recents: [], launchPath: null });
  useRepo.setState({ repo: null });
  dockPaneSelectAction.current = null;
}

beforeEach(resetStores);

describe('closed tab stack', () => {
  it('binds ctrl+shift+t to reopening the last closed tab in every scope', () => {
    const binding = KEYMAP.find((b) => b.id === 'app.reopenClosedTab');
    expect(binding?.keys).toEqual(['ctrl+shift+t']);
    expect(binding?.scope).toBe('app');
    expect(KEYMAP.some((b) => (b.id as string) === 'repo.themeSwitcher')).toBe(false);
  });

  it('reopens the most recently closed editor tab first, then the next', async () => {
    await setCurrentRepo('/repo-a');
    useClosedTabs.getState().setContextRepoPath('/repo-a');
    const ui = useUi.getState();
    ui.openEditorTab('a.ts');
    ui.openEditorTab('b.ts');
    ui.closeCenterTab('editor:a.ts');
    ui.closeCenterTab('editor:b.ts');
    expect(useClosedTabs.getState().entries).toHaveLength(2);

    expect(await reopenLastClosedTab('/repo')).toBe(true);
    expect(useUi.getState().centerEditor).toBe('b.ts');

    expect(await reopenLastClosedTab('/repo')).toBe(true);
    expect(useUi.getState().centerEditor).toBe('a.ts');
    expect(useClosedTabs.getState().entries).toHaveLength(0);
  });

  it('restores a working-change diff tab only in the repo it was closed in', async () => {
    await setCurrentRepo('/repo-a');
    useClosedTabs.getState().setContextRepoPath('/repo-a');
    const ui = useUi.getState();
    ui.openDiffTab({ path: 'src/App.tsx', staged: true });
    ui.closeCenterTab('diff:wc:1:src/App.tsx');

    await setCurrentRepo('/repo-b');
    expect(await reopenLastClosedTab('/repo')).toBe(false);
    expect(useClosedTabs.getState().entries).toHaveLength(1);

    await setCurrentRepo('/repo-a');
    expect(await reopenLastClosedTab('/repo')).toBe(true);
    expect(useUi.getState().centerDiff).toEqual({ path: 'src/App.tsx', staged: true });
    expect(useUi.getState().sidebarHiddenForDiff).toBe(true);
  });

  it('does not record bulk closes as reopenable tabs', async () => {
    await setCurrentRepo('/repo-a');
    useClosedTabs.getState().setContextRepoPath('/repo-a');
    const ui = useUi.getState();
    ui.openEditorTab('a.ts');
    ui.openEditorTab('b.ts');
    ui.closeAllCenterTabs();
    expect(useClosedTabs.getState().entries).toHaveLength(0);
    expect(await reopenLastClosedTab('/repo')).toBe(false);
  });

  it('reopens a closed dock terminal pane with its spawn program and opens the panel', async () => {
    await setCurrentRepo('/repo-a');
    const dock = useTerminalDock.getState();
    dock.ensureRepo('/repo-a');
    const paneId = dock.addPane('/repo-a', {
      cwd: '/repo-a',
      program: '/usr/local/bin/claude',
      args: ['--model', 'x'],
    });
    dock.closePane('/repo-a', paneId);
    expect(useClosedTabs.getState().entries).toHaveLength(1);

    expect(await reopenLastClosedTab('/repo')).toBe(true);
    const state = useTerminalDock.getState();
    const panes = state.panesByRepo['/repo-a'] ?? [];
    expect(panes).toHaveLength(2);
    const reopened = panes[panes.length - 1];
    expect(state.spawnByPane[`/repo-a::${reopened}`]).toEqual({
      program: '/usr/local/bin/claude',
      cwd: '/repo-a',
    });
    expect(useUi.getState().terminalOpen).toBe(true);
  });

  it('reopens a closed agent tab on the agents route but not on the repo route', async () => {
    await setCurrentRepo('/repo-a');
    const agents = useAgents.getState();
    const id = agents.openAgent('/repo-a', { name: 'Claude', program: 'claude', args: [] });
    agents.closeAgent(id);
    expect(useAgents.getState().tabs).toHaveLength(0);

    expect(await reopenLastClosedTab('/repo')).toBe(false);
    expect(useAgents.getState().tabs).toHaveLength(0);

    expect(await reopenLastClosedTab('/agents')).toBe(true);
    expect(useAgents.getState().tabs).toHaveLength(1);
    expect(useAgents.getState().tabs[0].program).toBe('claude');
    expect(useAgents.getState().launchPath).toBe('/repo-a');
  });

  it('reopens a closed repository tab from the home route', async () => {
    const repo = await ipc.repoInfo('/repo-b');
    const open = vi.fn(async () => repo);
    useRepo.setState({ open });
    useClosedTabs.getState().push({ kind: 'repo', path: '/repo-b', index: 0 });

    expect(await reopenLastClosedTab('/welcome')).toBe(true);
    expect(open).toHaveBeenCalledWith('/repo-b');
    expect(useClosedTabs.getState().entries).toHaveLength(0);
  });

  it('keeps a failed repository reopen on the stack', async () => {
    useRepo.setState({
      open: vi.fn(async () => {
        throw new Error('missing');
      }),
    });
    useClosedTabs.getState().push({ kind: 'repo', path: '/gone', index: 0 });

    expect(await reopenLastClosedTab('/welcome')).toBe(false);
    expect(useClosedTabs.getState().entries).toHaveLength(1);
  });

  it('dedupes repeated closes of the same center tab', async () => {
    await setCurrentRepo('/repo-a');
    useClosedTabs.getState().setContextRepoPath('/repo-a');
    const ui = useUi.getState();
    ui.openEditorTab('a.ts');
    ui.closeCenterTab('editor:a.ts');
    ui.openEditorTab('a.ts');
    ui.closeCenterTab('editor:a.ts');
    expect(useClosedTabs.getState().entries).toHaveLength(1);
  });
});
