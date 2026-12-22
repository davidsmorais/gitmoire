import { create } from 'zustand';
import { toast } from 'sonner';
import type { BranchInfo, RepoState, WorktreeInfo } from '@darkmagicstudios/core';
import { useRepo } from '@/features/repository/store';

export const BRANCH_DRAG_MIME = 'text/gitmoire-branch';

export type BranchDragOrigin = 'sidebar' | 'graph';

export type BranchDropActionKind =
  | 'mergeSourceIntoTarget'
  | 'squashMergeSourceIntoTarget'
  | 'mergeTargetIntoSource'
  | 'fastForwardTargetToSource'
  | 'rebaseSourceOntoTarget';

export interface BranchDropState {
  source: string;
  target: string;
  sourceIsRemote: boolean;
  canFf?: boolean;
}

interface BranchDragStore {
  branch: string | null;
  isRemote: boolean;
  origin: BranchDragOrigin | null;
  start: (branch: string, isRemote: boolean, origin: BranchDragOrigin) => void;
  clear: () => void;
}

export const useBranchDrag = create<BranchDragStore>((set) => ({
  branch: null,
  isRemote: false,
  origin: null,
  start: (branch, isRemote, origin) => set({ branch, isRemote, origin }),
  clear: () => set({ branch: null, isRemote: false, origin: null }),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('dragend', () => {
    if (useBranchDrag.getState().branch !== null) useBranchDrag.getState().clear();
  });
}

export function canAcceptBranchDrag(
  draggingBranch: string | null,
  draggingIsRemote: boolean,
  targetBranch: string,
  allowRemoteSource: boolean,
): boolean {
  if (!draggingBranch || draggingBranch === targetBranch) return false;
  if (draggingIsRemote && !allowRemoteSource) return false;
  return true;
}

export interface BranchDropContext {
  source: string;
  target: string;
  branches: readonly BranchInfo[];
  headBranch: string | null;
  isDetached: boolean;
  repoState: RepoState;
  allowRemoteSource: boolean;
}

export type BranchDropValidation =
  | { ok: true; source: string; target: string; sourceIsRemote: boolean }
  | {
      ok: false;
      reason: 'self' | 'invalid_source' | 'invalid_target' | 'detached_head' | 'busy_state';
      message?: string;
    };

export function validateBranchDrop(ctx: BranchDropContext): BranchDropValidation {
  if (!ctx.source || !ctx.target || ctx.source === ctx.target) {
    return { ok: false, reason: 'self' };
  }
  const targetBranch = ctx.branches.find((b) => !b.isRemote && b.name === ctx.target);
  if (!targetBranch) {
    return { ok: false, reason: 'invalid_target' };
  }
  const sourceBranch = ctx.branches.find((b) => b.name === ctx.source);
  if (!sourceBranch || (sourceBranch.isRemote && !ctx.allowRemoteSource)) {
    return { ok: false, reason: 'invalid_source' };
  }
  if (ctx.repoState !== 'clean') {
    return {
      ok: false,
      reason: 'busy_state',
      message: `Finish or abort the active ${ctx.repoState} before merging or rebasing`,
    };
  }
  if (ctx.isDetached || !ctx.headBranch) {
    return {
      ok: false,
      reason: 'detached_head',
      message: 'HEAD is detached — check out a branch first',
    };
  }
  return {
    ok: true,
    source: ctx.source,
    target: ctx.target,
    sourceIsRemote: sourceBranch.isRemote,
  };
}

export function checkoutBranchForAction(
  action: BranchDropActionKind,
  source: string,
  target: string,
): string {
  return action === 'mergeTargetIntoSource' || action === 'rebaseSourceOntoTarget'
    ? source
    : target;
}

export interface BranchDropActionContext {
  action: BranchDropActionKind;
  source: string;
  target: string;
  headBranch: string | null;
  isDetached: boolean;
  repoState: RepoState;
  dirtyCount: number;
  worktrees: readonly WorktreeInfo[];
}

export type BranchDropActionValidation =
  | { ok: true; checkoutBranch: string; needsCheckout: boolean }
  | {
      ok: false;
      reason: 'detached_head' | 'busy_state' | 'dirty_tree';
      message: string;
    }
  | {
      ok: false;
      reason: 'worktree_held';
      message: string;
      worktree: WorktreeInfo;
    };

export function validateBranchDropAction(ctx: BranchDropActionContext): BranchDropActionValidation {
  if (ctx.repoState !== 'clean') {
    return {
      ok: false,
      reason: 'busy_state',
      message: `Finish or abort the active ${ctx.repoState} before merging or rebasing`,
    };
  }
  if (ctx.isDetached || !ctx.headBranch) {
    return {
      ok: false,
      reason: 'detached_head',
      message: 'HEAD is detached — check out a branch first',
    };
  }
  const checkoutBranch = checkoutBranchForAction(ctx.action, ctx.source, ctx.target);
  const held = ctx.worktrees.find((w) => w.branch === checkoutBranch && !w.isCurrent);
  if (held) {
    return {
      ok: false,
      reason: 'worktree_held',
      worktree: held,
      message: `${checkoutBranch} is checked out in worktree ${held.displayName}`,
    };
  }
  const needsCheckout = ctx.headBranch !== checkoutBranch;
  if (needsCheckout && ctx.dirtyCount > 0) {
    return {
      ok: false,
      reason: 'dirty_tree',
      message: `Working tree has ${ctx.dirtyCount} uncommitted ${ctx.dirtyCount === 1 ? 'change' : 'changes'} — commit or stash before checking out ${checkoutBranch}`,
    };
  }
  return { ok: true, checkoutBranch, needsCheckout };
}

export function describeBranchDropDialog(
  source: string,
  target: string,
  headBranch: string | null,
): string {
  if (headBranch && headBranch !== target) {
    return `${target} will be checked out first when merging into ${target}.`;
  }
  return `Choose how to combine ${source} and ${target}.`;
}

export function toastBranchDropGuard(
  result: Exclude<BranchDropValidation, { ok: true }> | Exclude<BranchDropActionValidation, { ok: true }>,
): void {
  if (result.reason === 'worktree_held') {
    const wt = result.worktree;
    toast.error(result.message, {
      description: wt.isMissing
        ? 'That worktree path is missing — prune or remove it before running this action.'
        : 'Switch to that worktree instead of mutating it here.',
      action: wt.isMissing
        ? undefined
        : {
            label: 'Switch worktree',
            onClick: () => {
              void useRepo
                .getState()
                .open(wt.path)
                .catch((error) =>
                  toast.error(
                    `Could not open ${wt.displayName}: ${(error as { message?: string }).message ?? error}`,
                  ),
                );
            },
          },
    });
    return;
  }
  if (result.message) toast.error(result.message);
}
