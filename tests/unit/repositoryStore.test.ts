import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorktreeInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import * as snapshotCache from '@/features/repository/snapshotCache';
import { mergeKnownDirty, useRepo } from '@/features/repository/store';
import {
  estimateChipWidth,
  parseWorktreeBranches,
  worktreeBranchesKey,
  worktreeDirtySummary,
} from '@/features/graph/GraphRow';

vi.mock('@/features/ui/store', () => ({
  useUi: { getState: () => ({ addRepoTab: vi.fn(), markWorktreeTab: vi.fn() }) },
}));

afterEach(() => {
  useRepo.setState(useRepo.getInitialState());
  vi.restoreAllMocks();
});

describe('opening a repository', () => {
  it.each([false, true])('refreshes once (cached: %s)', async (cached) => {
    const repo = await ipc.openRepository('/work/project');
    const status = await ipc.status(repo.path);
    const lfs = await ipc.lfsStatus(repo.path);
    vi.spyOn(snapshotCache, 'readSnapshot').mockReturnValue(cached ? {
      repo,
      status,
      lfs,
      branches: [],
      tags: [],
      stashes: [],
      remotes: [],
      submodules: [],
      worktrees: [],
      conflicts: [],
    } : null);
    const refresh = vi.fn(async () => {});
    useRepo.setState({ refresh });

    await useRepo.getState().open(repo.path);

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(useRepo.getState().status).toBe(cached ? status : null);
    expect(useRepo.getState().refreshing).toBe(false);
  });
});

it('refreshes status and LFS together even when attributes changed', async () => {
  const repo = await ipc.repoInfo('/work/project');
  const status = {
    ...(await ipc.status(repo.path)),
    files: [{ path: '.gitattributes', origPath: null, staged: null, unstaged: 'modified' as const }],
  };
  const lfs = { detected: true, available: true, version: '3.0', paths: ['art.bin'] };
  const workingStatus = vi.spyOn(ipc, 'workingStatus').mockResolvedValue({ status, lfs });
  const statusOnly = vi.spyOn(ipc, 'status');
  const lfsOnly = vi.spyOn(ipc, 'lfsStatus');
  useRepo.setState({ repo });

  await useRepo.getState().refreshStatus({ includeLfs: true });

  expect(workingStatus).toHaveBeenCalledTimes(1);
  expect(workingStatus).toHaveBeenCalledWith(repo.path);
  expect(statusOnly).not.toHaveBeenCalled();
  expect(lfsOnly).not.toHaveBeenCalled();
  expect(useRepo.getState()).toMatchObject({ status, lfs, statusVersion: 1 });
});

it('keeps a newer plain status while still applying the combined LFS result', async () => {
  const repo = await ipc.repoInfo('/work/project');
  const status = await ipc.status(repo.path);
  const lfs = { detected: true, available: true, version: '3.0', paths: ['art.bin'] };
  const staleStatus = { ...status, files: [] };
  let finish = () => {};
  vi.spyOn(ipc, 'workingStatus').mockImplementation(() => new Promise((resolve) => {
    finish = () => resolve({ status: staleStatus, lfs });
  }));
  vi.spyOn(ipc, 'status').mockResolvedValue(status);
  useRepo.setState({ repo });

  const combined = useRepo.getState().refreshStatus({ includeLfs: true });
  await useRepo.getState().refreshStatus();
  finish();
  await combined;

  expect(useRepo.getState().status).toBe(status);
  expect(useRepo.getState().lfs).toBe(lfs);
  expect(useRepo.getState().statusVersion).toBe(1);
});

const wt = (overrides: Partial<WorktreeInfo> = {}): WorktreeInfo => ({
  name: 'wt',
  displayName: 'wt',
  path: '/work/wt',
  branch: 'feature/x',
  headOid: 'abc1234',
  isMain: false,
  isCurrent: false,
  isLocked: false,
  isDetached: false,
  isMissing: false,
  isDirty: null,
  changedFileCount: null,
  isMerged: false,
  ...overrides,
});

describe('worktree dirty counts in repository store and graph mapping', () => {
  it('preserves known isDirty and changedFileCount across includeDirty=false loads', () => {
    const previous = [
      wt({ path: '/work/a', name: 'a', branch: 'feat/a', isDirty: true, changedFileCount: 4 }),
      wt({ path: '/work/b', name: 'b', branch: 'feat/b', isDirty: false, changedFileCount: 0 }),
      wt({ path: '/work/c', name: 'c', branch: 'feat/c', isDirty: true, changedFileCount: 2 }),
      wt({ path: '/work/cur', name: 'cur', branch: 'main', isCurrent: true, isDirty: true, changedFileCount: 9 }),
    ];
    const next = [
      wt({ path: '/work/a', name: 'a', branch: 'feat/a', isDirty: null, changedFileCount: null }),
      wt({ path: '/work/b', name: 'b', branch: 'feat/b', isDirty: null, changedFileCount: null }),
      wt({ path: '/work/c', name: 'c', branch: 'feat/c', isMissing: true, isDirty: null, changedFileCount: null }),
      wt({ path: '/work/cur', name: 'cur', branch: 'main', isCurrent: true, isDirty: null, changedFileCount: null }),
    ];

    const merged = mergeKnownDirty(next, previous);
    expect(merged[0]).toMatchObject({ isDirty: true, changedFileCount: 4 });
    expect(merged[1]).toMatchObject({ isDirty: false, changedFileCount: 0 });
    expect(merged[2]).toMatchObject({ isMissing: true, isDirty: null, changedFileCount: null });
    expect(merged[3]).toMatchObject({ isCurrent: true, isDirty: null, changedFileCount: null });
  });

  it('overwrites preserved counts when concrete values arrive and tolerates legacy snapshots', () => {
    const legacy = [{ ...wt({ path: '/work/a', isDirty: true }), changedFileCount: undefined as unknown as number | null }];
    const fast = [wt({ path: '/work/a', isDirty: null, changedFileCount: null })];
    expect(mergeKnownDirty(fast, legacy)[0]).toMatchObject({ isDirty: true, changedFileCount: null });

    const fresh = [wt({ path: '/work/a', isDirty: false, changedFileCount: 0 })];
    const prior = [wt({ path: '/work/a', isDirty: true, changedFileCount: 3 })];
    expect(mergeKnownDirty(fresh, prior)[0]).toMatchObject({ isDirty: false, changedFileCount: 0 });
  });

  it('refreshWorktrees updates counts and discards stale out-of-order responses', async () => {
    const repo = await ipc.repoInfo('/work/project');
    const initial = [
      wt({ path: repo.path, name: 'main', branch: 'main', isMain: true, isCurrent: true }),
      wt({ path: '/work/feat', name: 'feat', branch: 'feature/x', isDirty: false, changedFileCount: 0 }),
    ];
    useRepo.setState({ repo, worktrees: initial });

    let finishFirst = () => {};
    const stale = [
      initial[0],
      wt({ path: '/work/feat', name: 'feat', branch: 'feature/x', isDirty: true, changedFileCount: 1 }),
    ];
    const latest = [
      initial[0],
      wt({ path: '/work/feat', name: 'feat', branch: 'feature/x', isDirty: true, changedFileCount: 5 }),
    ];
    const spy = vi
      .spyOn(ipc, 'worktrees')
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finishFirst = () => resolve(stale);
          }),
      )
      .mockResolvedValueOnce(latest);

    const first = useRepo.getState().refreshWorktrees();
    await useRepo.getState().refreshWorktrees();
    finishFirst();
    await first;

    expect(spy).toHaveBeenCalledTimes(2);
    expect(useRepo.getState().worktrees[1]).toMatchObject({ isDirty: true, changedFileCount: 5 });
  });

  it('refreshWorktrees skips IPC when no other non-missing worktrees exist', async () => {
    const repo = await ipc.repoInfo('/work/project');
    useRepo.setState({
      repo,
      worktrees: [
        wt({ path: repo.path, isMain: true, isCurrent: true }),
        wt({ path: '/work/gone', isMissing: true }),
      ],
    });
    const spy = vi.spyOn(ipc, 'worktrees');
    await useRepo.getState().refreshWorktrees();
    expect(spy).not.toHaveBeenCalled();
  });

  it('maps non-current worktree counts to graph badges and tooltips cleanly', () => {
    const list = [
      wt({ path: '/work/main', name: 'main', displayName: 'main', branch: 'develop', isMain: true, isCurrent: true, changedFileCount: 9 }),
      wt({ path: '/work/fx', name: 'wt-fx', displayName: 'feature-x', branch: 'feature/x', isDirty: true, changedFileCount: 3 }),
      wt({ path: '/work/one', name: 'wt-one', displayName: 'one-fix', branch: 'fix/one', isDirty: true, changedFileCount: 1 }),
      wt({ path: '/work/clean', name: 'wt-clean', displayName: 'clean-wt', branch: 'feature/clean', isDirty: false, changedFileCount: 0 }),
      wt({ path: '/work/missing', name: 'wt-miss', displayName: 'missing-wt', branch: 'feature/missing', isMissing: true, changedFileCount: 4 }),
    ];

    const key = worktreeBranchesKey(list);
    const map = parseWorktreeBranches(key);

    expect(map.has('develop')).toBe(false);
    expect(map.get('feature/x')).toEqual({
      name: 'wt-fx',
      displayName: 'feature-x',
      changedFileCount: 3,
      isMissing: false,
    });
    expect(worktreeDirtySummary(map.get('feature/x'))).toBe('3 uncommitted changes in worktree feature-x');
    expect(worktreeDirtySummary(map.get('fix/one'))).toBe('1 uncommitted change in worktree one-fix');
    expect(worktreeDirtySummary(map.get('feature/clean'))).toBeNull();
    expect(map.get('feature/missing')?.changedFileCount).toBeNull();
    expect(worktreeDirtySummary(map.get('feature/missing'))).toBeNull();

    const group = {
      label: 'feature/x',
      primary: { name: 'refs/heads/feature/x', shorthand: 'feature/x', kind: 'localBranch' as const, isHead: false },
      local: true,
      remote: false,
      tag: false,
      detachedHead: false,
    };
    const cleanWidth = estimateChipWidth(group, false, map.get('feature/clean'));
    const dirtyWidth = estimateChipWidth(group, false, map.get('feature/x'));
    const headWidth = estimateChipWidth(group, true, map.get('feature/x'));
    expect(dirtyWidth).toBeGreaterThan(cleanWidth);
    expect(headWidth).toBeLessThan(dirtyWidth + 14);
  });
});
