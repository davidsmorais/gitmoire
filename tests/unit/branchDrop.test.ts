import { describe, expect, it } from 'vitest';
import type { BranchInfo, WorktreeInfo } from '@darkmagicstudios/core';
import {
  BRANCH_DRAG_MIME,
  canAcceptBranchDrag,
  checkoutBranchForAction,
  describeBranchDropDialog,
  useBranchDrag,
  validateBranchDrop,
  validateBranchDropAction,
} from '@/features/repository/branchDrop';

const branch = (name: string, isRemote = false, isHead = false): BranchInfo => ({
  name,
  isRemote,
  isHead,
  upstream: null,
  ahead: 0,
  behind: 0,
  targetOid: 'abc1234',
  lastCommitTime: 0,
});

const worktree = (name: string, branchName: string | null, isCurrent = false): WorktreeInfo => ({
  name,
  displayName: name,
  path: `/tmp/${name}`,
  branch: branchName,
  headOid: 'abc1234',
  isMain: isCurrent,
  isCurrent,
  isLocked: false,
  isDetached: false,
  isMissing: false,
  isDirty: false,
  changedFileCount: null,
  isMerged: false,
});

const branches: BranchInfo[] = [
  branch('main', false, true),
  branch('develop'),
  branch('feature/drag'),
  branch('origin/main', true),
];

describe('branchDrop', () => {
  it('uses the shared sidebar MIME payload key', () => {
    expect(BRANCH_DRAG_MIME).toBe('text/gitmoire-branch');
  });

  it('tracks active cross-pane drag state in useBranchDrag', () => {
    useBranchDrag.getState().start('feature/drag', false, 'graph');
    expect(useBranchDrag.getState().branch).toBe('feature/drag');
    expect(useBranchDrag.getState().isRemote).toBe(false);
    expect(useBranchDrag.getState().origin).toBe('graph');
    useBranchDrag.getState().clear();
    expect(useBranchDrag.getState().branch).toBeNull();
    expect(useBranchDrag.getState().origin).toBeNull();
  });

  it('filters drag-over acceptance by self-target and remote allowance', () => {
    expect(canAcceptBranchDrag(null, false, 'main', false)).toBe(false);
    expect(canAcceptBranchDrag('main', false, 'main', false)).toBe(false);
    expect(canAcceptBranchDrag('develop', false, 'main', false)).toBe(true);
    expect(canAcceptBranchDrag('origin/main', true, 'main', false)).toBe(false);
    expect(canAcceptBranchDrag('origin/main', true, 'main', true)).toBe(true);
  });

  it('validates drop eligibility and blocks self, non-local, detached HEAD, and busy states', () => {
    expect(
      validateBranchDrop({
        source: 'main',
        target: 'main',
        branches,
        headBranch: 'main',
        isDetached: false,
        repoState: 'clean',
        allowRemoteSource: false,
      }),
    ).toEqual({ ok: false, reason: 'self' });

    expect(
      validateBranchDrop({
        source: 'v1.0.0',
        target: 'main',
        branches,
        headBranch: 'main',
        isDetached: false,
        repoState: 'clean',
        allowRemoteSource: false,
      }),
    ).toEqual({ ok: false, reason: 'invalid_source' });

    expect(
      validateBranchDrop({
        source: 'origin/main',
        target: 'main',
        branches,
        headBranch: 'main',
        isDetached: false,
        repoState: 'clean',
        allowRemoteSource: false,
      }),
    ).toEqual({ ok: false, reason: 'invalid_source' });

    expect(
      validateBranchDrop({
        source: 'origin/main',
        target: 'main',
        branches,
        headBranch: 'main',
        isDetached: false,
        repoState: 'clean',
        allowRemoteSource: true,
      }),
    ).toEqual({ ok: true, source: 'origin/main', target: 'main', sourceIsRemote: true });

    expect(
      validateBranchDrop({
        source: 'develop',
        target: 'origin/main',
        branches,
        headBranch: 'main',
        isDetached: false,
        repoState: 'clean',
        allowRemoteSource: false,
      }),
    ).toEqual({ ok: false, reason: 'invalid_target' });

    const detached = validateBranchDrop({
      source: 'develop',
      target: 'main',
      branches,
      headBranch: null,
      isDetached: true,
      repoState: 'clean',
      allowRemoteSource: false,
    });
    expect(detached.ok).toBe(false);
    if (!detached.ok) {
      expect(detached.reason).toBe('detached_head');
      expect(detached.message).toMatch(/detached/i);
    }

    const busy = validateBranchDrop({
      source: 'develop',
      target: 'main',
      branches,
      headBranch: 'main',
      isDetached: false,
      repoState: 'merge',
      allowRemoteSource: false,
    });
    expect(busy.ok).toBe(false);
    if (!busy.ok) {
      expect(busy.reason).toBe('busy_state');
      expect(busy.message).toMatch(/merge/i);
    }
  });

  it('maps each drop action to the branch that must be checked out', () => {
    expect(checkoutBranchForAction('mergeSourceIntoTarget', 'feature/drag', 'main')).toBe('main');
    expect(checkoutBranchForAction('fastForwardTargetToSource', 'feature/drag', 'main')).toBe('main');
    expect(checkoutBranchForAction('mergeTargetIntoSource', 'feature/drag', 'main')).toBe('feature/drag');
    expect(checkoutBranchForAction('rebaseSourceOntoTarget', 'feature/drag', 'main')).toBe('feature/drag');
  });

  it('blocks worktree-held checkout targets while allowing reverse actions', () => {
    const worktrees = [worktree('main', 'main', true), worktree('wt-dev', 'develop', false)];

    const blocked = validateBranchDropAction({
      action: 'mergeSourceIntoTarget',
      source: 'main',
      target: 'develop',
      headBranch: 'main',
      isDetached: false,
      repoState: 'clean',
      dirtyCount: 0,
      worktrees,
    });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok && blocked.reason === 'worktree_held') {
      expect(blocked.worktree.displayName).toBe('wt-dev');
      expect(blocked.message).toContain('wt-dev');
    } else {
      throw new Error('expected worktree_held');
    }

    const reverseAllowed = validateBranchDropAction({
      action: 'mergeTargetIntoSource',
      source: 'main',
      target: 'develop',
      headBranch: 'main',
      isDetached: false,
      repoState: 'clean',
      dirtyCount: 0,
      worktrees,
    });
    expect(reverseAllowed).toEqual({ ok: true, checkoutBranch: 'main', needsCheckout: false });
  });

  it('allows dirty working tree when no checkout is needed and blocks with file count when checkout is needed', () => {
    const noCheckout = validateBranchDropAction({
      action: 'mergeSourceIntoTarget',
      source: 'develop',
      target: 'main',
      headBranch: 'main',
      isDetached: false,
      repoState: 'clean',
      dirtyCount: 3,
      worktrees: [],
    });
    expect(noCheckout).toEqual({ ok: true, checkoutBranch: 'main', needsCheckout: false });

    const needsCheckoutPlural = validateBranchDropAction({
      action: 'mergeTargetIntoSource',
      source: 'develop',
      target: 'main',
      headBranch: 'main',
      isDetached: false,
      repoState: 'clean',
      dirtyCount: 3,
      worktrees: [],
    });
    expect(needsCheckoutPlural.ok).toBe(false);
    if (!needsCheckoutPlural.ok) {
      expect(needsCheckoutPlural.reason).toBe('dirty_tree');
      expect(needsCheckoutPlural.message).toContain('3 uncommitted changes');
      expect(needsCheckoutPlural.message).toContain('develop');
    }

    const needsCheckoutSingular = validateBranchDropAction({
      action: 'rebaseSourceOntoTarget',
      source: 'develop',
      target: 'main',
      headBranch: 'main',
      isDetached: false,
      repoState: 'clean',
      dirtyCount: 1,
      worktrees: [],
    });
    expect(needsCheckoutSingular.ok).toBe(false);
    if (!needsCheckoutSingular.ok) {
      expect(needsCheckoutSingular.message).toContain('1 uncommitted change');
    }
  });

  it('describes checkout behavior in the dialog commentary', () => {
    expect(describeBranchDropDialog('develop', 'main', 'main')).toBe(
      'Choose how to combine develop and main.',
    );
    expect(describeBranchDropDialog('feature/drag', 'develop', 'main')).toBe(
      'develop will be checked out first when merging into develop.',
    );
  });
});
