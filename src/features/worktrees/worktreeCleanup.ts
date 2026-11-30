import { toast } from 'sonner';
import type { RepositoryInfo, WorktreeInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { failToast } from '@/shared/copy';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { killTerminalSession } from '@/features/terminal/sessions';
import { useAgents } from '@/features/agents/store';

export async function releaseOrchestraWorktree(cwd: string): Promise<void> {
  let info: RepositoryInfo;
  try {
    info = await ipc.repoInfo(cwd);
  } catch {
    return;
  }
  if (!info.isWorktree || !info.mainPath) return;
  const mainPath = info.mainPath;
  let list: WorktreeInfo[];
  try {
    list = await ipc.worktrees(mainPath, false);
  } catch {
    return;
  }
  const wt = list.find((w) => w.path === cwd && !w.isMain);
  if (!wt || wt.isMissing) return;
  if (wt.isDirty === true) return;
  useUi.getState().closeRepoTab(cwd);
  killTerminalSession(cwd);
  useAgents.getState().closeAllForRepo(cwd);
  try {
    await ipc.worktreeRemove(mainPath, wt.name, false);
    toast.success(`Removed worktree ${wt.displayName}`);
    await refreshRepoAfterWorktreeChange(mainPath);
  } catch (error) {
    failToast(`Remove worktree ${wt.displayName}`, error);
  }
}

export async function pruneMergedWorktreeEntry(
  mainPath: string,
  wt: WorktreeInfo,
  forceDirty: boolean,
  allWorktrees: WorktreeInfo[] = [],
): Promise<void> {
  if (wt.isMain || wt.isMissing || wt.isDetached || !wt.branch || !wt.isMerged) return;
  if (wt.isCurrent) {
    const main = allWorktrees.find((w) => w.isMain);
    if (main) {
      try {
        await useRepo.getState().open(main.path);
      } catch (error) {
        failToast(`Switch to ${main.displayName}`, error);
        return;
      }
    }
  }
  useUi.getState().closeRepoTab(wt.path);
  killTerminalSession(wt.path);
  useAgents.getState().closeAllForRepo(wt.path);
  try {
    await ipc.worktreeRemove(mainPath, wt.name, forceDirty);
  } catch (error) {
    failToast('Remove worktree', error);
    return;
  }
  try {
    await ipc.deleteBranch(mainPath, wt.branch, false);
    toast.success(`Removed ${wt.displayName} and deleted ${wt.branch}`);
  } catch (error) {
    failToast(`Worktree removed, but deleting ${wt.branch}`, error);
  }
  await refreshRepoAfterWorktreeChange(mainPath);
}

export async function cleanMergedWorktrees(mainPath: string, worktrees: WorktreeInfo[]): Promise<number> {
  const targets = worktrees.filter((w) => !w.isMain && !w.isMissing && !w.isDetached && w.branch && w.isMerged);
  if (targets.length === 0) return 0;
  let pruned = 0;
  for (const wt of targets) {
    const dirty = wt.isDirty === true;
    if (wt.isCurrent) {
      const main = worktrees.find((w) => w.isMain);
      if (!main) continue;
      try {
        await useRepo.getState().open(main.path);
      } catch {
        continue;
      }
    }
    try {
      await pruneMergedWorktreeEntry(mainPath, wt, dirty, worktrees);
      pruned += 1;
    } catch {}
  }
  return pruned;
}

async function refreshRepoAfterWorktreeChange(mainPath: string): Promise<void> {
  const repo = useRepo.getState();
  const openPath = repo.repo?.path;
  if (!openPath || (openPath !== mainPath && repo.repo?.mainPath !== mainPath)) return;
  try {
    await repo.refresh();
    const { useGraph } = await import('@/features/graph/store');
    const graphPath = repo.repo?.path ?? mainPath;
    await useGraph.getState().reload(graphPath);
  } catch {}
}
