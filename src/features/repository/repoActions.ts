import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { confirmDialog, confirmGuarded } from '@/components/confirm';
import { failToast } from '@/shared/copy';
import { useRepo } from './store';
import { useUi } from '@/features/ui/store';
import { useSettings } from '@/features/settings/store';
import { pathForJumpSlot } from '@/features/repository/repoGroups';
import { killTerminalSession } from '@/features/terminal/sessions';
import { useAgents } from '@/features/agents/store';
import { navigateToRepo } from '@/features/repository/repoNavigate';
import { useClosedTabs } from '@/features/ui/closedTabs';

export function activateRepo(path: string): void {
  const repo = useRepo.getState();
  if (repo.repo?.path === path) {
    navigateToRepo();
    return;
  }
  void repo
    .open(path)
    .then(() => navigateToRepo())
    .catch((error) => {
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
  const index = ui.repoTabs.indexOf(path);
  if (index >= 0) useClosedTabs.getState().push({ kind: 'repo', path, index });
  const remaining = ui.repoTabs.filter((tab) => tab !== path);
  ui.closeRepoTab(path);
  killTerminalSession(path);
  useAgents.getState().closeAllForRepo(path);
  if (repo.repo?.path !== path) return;
  const fallback = remaining[remaining.length - 1];
  if (fallback) activateRepo(fallback);
  else repo.close();
}

export async function requestCloseRepo(path: string): Promise<void> {
  const ui = useUi.getState();
  const repoState = useRepo.getState();
  const current = repoState.repo;
  const isWorktreeTab =
    ui.worktreeTabs.includes(path) || (current?.path === path && current.isWorktree);
  if (!isWorktreeTab) {
    closeRepo(path);
    return;
  }
  const mainPath =
    ui.worktreeMainPaths[path] ?? (current?.path === path ? current.mainPath : null) ?? null;
  let entry: { name: string; branch: string | null; isDetached: boolean; isMissing: boolean; isDirty: boolean | null; isMerged: boolean } | null = null;
  try {
    const list = await ipc.worktrees(mainPath ?? path);
    entry = list.find((w) => w.path === path && !w.isMain) ?? null;
  } catch {
    entry = null;
  }
  const name = entry?.name ?? path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  const branch = entry?.branch ?? null;
  const isDetached = entry?.isDetached ?? false;
  const isMissing = entry?.isMissing ?? false;
  const isMerged = entry?.isMerged ?? false;
  const dirty = current?.path === path
    ? (repoState.status ? repoState.status.files.length > 0 : (entry?.isDirty === true))
    : entry?.isDirty === true;
  closeRepo(path);
  const removalBase = mainPath ?? path;
  if (isMissing) {
    const forget = await confirmDialog({
      title: `Also forget worktree "${name}"?`,
      description: 'The folder is already missing. Forgetting removes it from the worktree list.',
      path,
      confirmLabel: 'Forget worktree',
      cancelLabel: 'Keep entry',
      destructive: true,
    });
    if (!forget) return;
    try {
      await ipc.worktreeRemove(removalBase, name, false);
      toast.success(`Forgot ${name}`);
      await refreshAfterWorktreeChange();
    } catch (error) {
      failToast('Forget worktree', error);
    }
    return;
  }
  const branchNote = branch && !isDetached
    ? ` The branch ${branch} and its commits stay unless you delete it too.`
    : ' Commits stay in the repository.';
  const remove = await confirmDialog({
    title: `Also remove worktree "${name}"?`,
    description: dirty
      ? `The tab is closed. Removing deletes the folder and everything in it, including uncommitted changes.${branchNote}`
      : `The tab is closed. The folder stays unless you remove it.${branchNote}`,
    path,
    confirmLabel: dirty ? 'Delete changes and remove' : 'Remove worktree',
    cancelLabel: 'Keep folder',
    destructive: true,
  });
  if (!remove) return;
  try {
    await ipc.worktreeRemove(removalBase, name, dirty);
    toast.success(`Removed worktree ${name}`);
  } catch (error) {
    failToast('Remove worktree', error);
    return;
  }
  await refreshAfterWorktreeChange();
  if (!branch || isDetached) return;
  const branchBase = mainPath ?? useRepo.getState().repo?.path ?? null;
  if (!branchBase) return;
  const deleteBranch = await confirmGuarded(
    {
      title: `Also delete branch "${branch}"?`,
      description: isMerged
        ? `The worktree folder is gone. ${branch} is merged, so deleting the branch is safe.`
        : `The worktree folder is gone. Commits on ${branch} become unreachable unless merged.`,
      confirmLabel: 'Delete branch',
      cancelLabel: 'Keep branch',
      destructive: true,
    },
    {
      confirmEnabled: () => useSettings.getState().confirmDeleteBranch,
      onDismiss: () => useSettings.getState().setConfirmDeleteBranch(false),
    },
  );
  if (!deleteBranch) return;
  try {
    await ipc.deleteBranch(branchBase, branch, false);
    toast.success(`Deleted branch ${branch}`);
  } catch (error) {
    failToast(`Worktree removed, but deleting ${branch}`, error);
  }
  await refreshAfterWorktreeChange();
}

async function refreshAfterWorktreeChange(): Promise<void> {
  try {
    await useRepo.getState().refresh();
    const currentPath = useRepo.getState().repo?.path;
    if (currentPath) {
      const { useGraph } = await import('@/features/graph/store');
      await useGraph.getState().reload(currentPath);
    }
  } catch {
    return;
  }
}
