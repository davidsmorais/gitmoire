import { failToast } from '@/shared/copy';
import { toastOutcome } from '@/shared/toastOutcome';
import { ipc, type OpOutcome } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useUndo } from '@/features/history/undoStore';
import {
  toastBranchDropGuard,
  validateBranchDropAction,
  type BranchDropActionKind,
} from '@/features/repository/branchDrop';

const outcomeOk = (result: unknown) => {
  const status = (result as { status?: string } | undefined)?.status;
  return (
    status === undefined ||
    status === 'ok' ||
    status === 'fast_forward' ||
    status === 'squash'
  );
};

export function mergeDirtyAbort(): boolean {
  return (useRepo.getState().status?.files.length ?? 0) > 0;
}

export async function runMergeSequence(
  source: string,
  target: string,
  noFf: boolean,
  squash = false,
): Promise<boolean> {
  const path = useRepo.getState().repo?.path;
  if (!path) return false;
  try {
    const info = await ipc.repoInfo(path);
    if (info.headBranch !== target) {
      await useUndo.getState().tracked({
        path,
        kind: 'checkout',
        label: `Checkout ${target}`,
        action: () => ipc.checkout(path, target),
      });
    }
  } catch (error) {
    failToast('Merge', error);
    return false;
  }
  try {
    const result = (await useUndo.getState().tracked({
      path,
      kind: squash ? 'squashMerge' : 'merge',
      label: squash ? `Squash merge ${source} into ${target}` : `Merge ${source} into ${target}`,
      action: () => ipc.merge(path, source, noFf, squash),
      shouldRecord: (r) => outcomeOk(r) && (!squash || (r as OpOutcome | undefined)?.status === 'squash'),
    })) as OpOutcome | undefined;
    if (squash && result?.status === 'squash' && result.undoToken) {
      useUndo.setState((s) => {
        const stack = [...s.undoStack];
        const last = stack[stack.length - 1];
        if (last?.kind !== 'squashMerge' || last.repoPath !== path) return s;
        stack[stack.length - 1] = { ...last, extra: { undoToken: result.undoToken! } };
        return { ...s, undoStack: stack };
      });
    }
    toastOutcome(result, `Merge ${source} into ${target} done`);
  } catch (error) {
    failToast(`Merge ${source} into ${target}`, error);
    return false;
  }
  return true;
}

export async function runRebaseSequence(source: string, target: string): Promise<boolean> {
  const path = useRepo.getState().repo?.path;
  if (!path) return false;
  try {
    const info = await ipc.repoInfo(path);
    if (info.headBranch !== source) {
      await useUndo.getState().tracked({
        path,
        kind: 'checkout',
        label: `Checkout ${source}`,
        action: () => ipc.checkout(path, source),
      });
    }
  } catch (error) {
    failToast('Rebase', error);
    return false;
  }
  try {
    const result = (await useUndo.getState().tracked({
      path,
      kind: 'rebase',
      label: `Rebase ${source} onto ${target}`,
      action: () => ipc.rebase(path, target),
      shouldRecord: outcomeOk,
    })) as OpOutcome | undefined;
    toastOutcome(result, `Rebase ${source} onto ${target} done`);
  } catch (error) {
    failToast(`Rebase ${source} onto ${target}`, error);
    return false;
  }
  return true;
}

export async function executeBranchDropAction(
  action: BranchDropActionKind,
  source: string,
  target: string,
): Promise<'blocked' | 'blocked_worktree' | 'ok' | 'failed'> {
  const { repo, status, worktrees } = useRepo.getState();
  if (!repo) return 'failed';
  const check = validateBranchDropAction({
    action,
    source,
    target,
    headBranch: repo.headBranch,
    isDetached: repo.isDetached,
    repoState: repo.state,
    dirtyCount: status?.files.length ?? 0,
    worktrees,
  });
  if (!check.ok) {
    toastBranchDropGuard(check);
    return check.reason === 'worktree_held' ? 'blocked_worktree' : 'blocked';
  }
  let ok = false;
  if (action === 'mergeSourceIntoTarget') {
    ok = await runMergeSequence(source, target, true);
  } else if (action === 'squashMergeSourceIntoTarget') {
    ok = await runMergeSequence(source, target, false, true);
  } else if (action === 'mergeTargetIntoSource') {
    ok = await runMergeSequence(target, source, true);
  } else if (action === 'fastForwardTargetToSource') {
    ok = await runMergeSequence(source, target, false);
  } else {
    ok = await runRebaseSequence(source, target);
  }
  return ok ? 'ok' : 'failed';
}
