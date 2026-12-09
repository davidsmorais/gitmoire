import { afterEach, describe, expect, it, vi } from 'vitest';
import { ipc } from '@/core/ipc';
import * as snapshotCache from '@/features/repository/snapshotCache';
import { useRepo } from '@/features/repository/store';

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
