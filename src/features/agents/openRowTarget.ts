import { toast } from 'sonner';
import type { WorkingStatFile } from '@darkmagicstudios/core';
import { activateRepo } from '@/features/repository/repoActions';
import { navigateToRepo } from '@/features/repository/repoNavigate';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { openTerminalTab } from '@/features/terminal/openTab';

export const openPathGraph = (path: string): void => {
  useUi.getState().setActiveCenterTab('graph');
  activateRepo(path);
};

export const openPathTerminal = (path: string): void => {
  activateRepo(path);
  openTerminalTab(path, { cwd: path, program: '', args: [] });
};

export async function openWorkingFileDiff(
  repoPath: string,
  file: Pick<WorkingStatFile, 'path' | 'staged' | 'unstaged'>,
): Promise<void> {
  const repo = useRepo.getState();
  if (repo.repo?.path !== repoPath) {
    try {
      await repo.open(repoPath);
    } catch (error) {
      toast.error(`Could not open: ${(error as { message?: string }).message ?? error}`);
      return;
    }
  }
  const target = { path: file.path, staged: file.staged && !file.unstaged };
  navigateToRepo();
  window.setTimeout(() => {
    const ui = useUi.getState();
    ui.selectFile(target);
    ui.openCenterDiff(target);
  }, 0);
}
