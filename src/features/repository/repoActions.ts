import { toast } from 'sonner';
import { useRepo } from './store';
import { useUi } from '@/features/ui/store';
import { useSettings } from '@/features/settings/store';
import { pathForJumpSlot } from '@/features/repository/repoGroups';
import { killTerminalSession } from '@/features/terminal/sessions';
import { useAgents } from '@/features/agents/store';

export function activateRepo(path: string): void {
  const repo = useRepo.getState();
  if (repo.repo?.path === path) return;
  void repo.open(path).catch((error) => {
    toast.error(`Could not open: ${(error as { message?: string }).message ?? error}`);
    useUi.getState().closeRepoTab(path);
    killTerminalSession(path);
    useAgents.getState().closeAllForRepo(path);
  });
}

export function activateRepoTab(index: number): void {
  const path = useUi.getState().repoTabs[index];
  if (path) activateRepo(path);
}

export function activateRepoJumpSlot(slot: number): void {
  const ui = useUi.getState();
  const settings = useSettings.getState();
  const pinned = pathForJumpSlot(slot, ui.repoTabs, settings.repoJumpShortcuts, ui.worktreeMainPaths);
  if (pinned) {
    activateRepo(pinned);
    return;
  }
  activateRepoTab(slot - 1);
}

export function cycleRepoTab(step: 1 | -1): void {
  const { repoTabs } = useUi.getState();
  if (repoTabs.length < 2) return;
  const current = repoTabs.indexOf(useRepo.getState().repo?.path ?? '');
  const next = current < 0 ? 0 : (current + step + repoTabs.length) % repoTabs.length;
  activateRepoTab(next);
}

export function closeRepo(path: string): void {
  const ui = useUi.getState();
  const repo = useRepo.getState();
  const remaining = ui.repoTabs.filter((tab) => tab !== path);
  ui.closeRepoTab(path);
  killTerminalSession(path);
  useAgents.getState().closeAllForRepo(path);
  if (repo.repo?.path !== path) return;
  const fallback = remaining[remaining.length - 1];
  if (fallback) activateRepo(fallback);
  else repo.close();
}
