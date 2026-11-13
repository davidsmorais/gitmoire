import { useAgents } from './store';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { useSettings } from '@/features/settings/store';
import { pathForJumpSlot } from '@/features/repository/repoGroups';

export function selectAgentRepo(path: string, openTab = false): void {
  const agents = useAgents.getState();
  agents.setLaunchPath(path);
  if ((openTab || useUi.getState().repoTabs.includes(path)) && useRepo.getState().repo?.path !== path) {
    void useRepo.getState().open(path).catch(() => undefined);
  }
}

export const selectAgentWorktree = (path: string): void => selectAgentRepo(path, true);

export function cycleAgentRepo(step: 1 | -1): void {
  const { repoNavPaths, launchPath } = useAgents.getState();
  if (repoNavPaths.length === 0) return;
  const index = launchPath ? repoNavPaths.indexOf(launchPath) : -1;
  const next =
    index < 0
      ? step === 1
        ? 0
        : repoNavPaths.length - 1
      : (index + step + repoNavPaths.length) % repoNavPaths.length;
  const path = repoNavPaths[next];
  if (path) selectAgentRepo(path);
}

export function focusAgentRepoSlot(slot: number): void {
  const ui = useUi.getState();
  const path =
    pathForJumpSlot(slot, ui.repoTabs, useSettings.getState().repoJumpShortcuts, ui.worktreeMainPaths) ??
    ui.repoTabs[slot - 1] ??
    useAgents.getState().repoNavPaths[slot - 1] ??
    null;
  if (path) selectAgentRepo(path);
}

export function activateAgentTab(tabId: string): void {
  const agents = useAgents.getState();
  agents.setActive(tabId);
  const tab = agents.tabs.find((t) => t.id === tabId);
  if (tab && agents.launchPath !== tab.repoPath) selectAgentRepo(tab.repoPath);
}
