import { beforeEach, describe, expect, it, vi } from 'vitest';

const ipcMock = vi.hoisted(() => ({
  commit: vi.fn(),
  amend: vi.fn(),
  commitBatch: vi.fn(),
  lfsUnconfirmed: vi.fn(),
}));
const confirmMock = vi.hoisted(() => vi.fn());

vi.mock('@/core/ipc', () => ({ ipc: ipcMock }));
vi.mock('@/components/confirm', () => ({ confirmDialog: confirmMock }));

import { commitBatchWithLfsGuard, commitWithLfsGuard } from '@/features/commit/lfsGuard';

const unconfirmed = () => Object.assign(new Error('raw blobs'), { code: 'lfs_unconfirmed' });

describe('commitWithLfsGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('commits straight through when nothing needs confirmation', async () => {
    ipcMock.commit.mockResolvedValueOnce('oid-1');
    await expect(commitWithLfsGuard('/repo', 'msg', true)).resolves.toBe('oid-1');
    expect(ipcMock.commit).toHaveBeenCalledTimes(1);
    expect(ipcMock.commit).toHaveBeenCalledWith('/repo', 'msg', true, false);
    expect(confirmMock).not.toHaveBeenCalled();
  });

  it('asks once and retries with confirmLfs when the user confirms', async () => {
    ipcMock.commit.mockRejectedValueOnce(unconfirmed()).mockResolvedValueOnce('oid-2');
    ipcMock.lfsUnconfirmed.mockResolvedValueOnce(['a.bin', 'b.bin']);
    confirmMock.mockResolvedValueOnce(true);

    await expect(commitWithLfsGuard('/repo', 'msg', false)).resolves.toBe('oid-2');
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(confirmMock.mock.calls[0][0].title).toBe('Commit 2 LFS files as raw blobs?');
    expect(ipcMock.commit).toHaveBeenLastCalledWith('/repo', 'msg', false, true);
    expect(ipcMock.commit).toHaveBeenCalledTimes(2);
  });

  it('uses a generic title when the unconfirmed list is empty or unavailable', async () => {
    ipcMock.commit.mockRejectedValueOnce(unconfirmed()).mockResolvedValueOnce('oid-3');
    ipcMock.lfsUnconfirmed.mockRejectedValueOnce(new Error('boom'));
    confirmMock.mockResolvedValueOnce(true);

    await commitWithLfsGuard('/repo', 'msg', false);
    expect(confirmMock.mock.calls[0][0].title).toBe('Commit LFS files as raw blobs?');
  });

  it('throws a quiet lfs_cancelled error when the user cancels, without retrying', async () => {
    ipcMock.commit.mockRejectedValueOnce(unconfirmed());
    ipcMock.lfsUnconfirmed.mockResolvedValueOnce(['a.bin']);
    confirmMock.mockResolvedValueOnce(false);

    await expect(commitWithLfsGuard('/repo', 'msg', false)).rejects.toMatchObject({ code: 'lfs_cancelled' });
    expect(ipcMock.commit).toHaveBeenCalledTimes(1);
  });

  it('rethrows unrelated errors without prompting', async () => {
    const other = Object.assign(new Error('nope'), { code: 'hook_failed' });
    ipcMock.commit.mockRejectedValueOnce(other);

    await expect(commitWithLfsGuard('/repo', 'msg', false)).rejects.toBe(other);
    expect(confirmMock).not.toHaveBeenCalled();
  });
});

describe('commitBatchWithLfsGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('routes the batch through the same confirm-and-retry-once flow', async () => {
    const commits = [{ message: 'one', units: [] }];
    ipcMock.commitBatch.mockRejectedValueOnce(unconfirmed()).mockResolvedValueOnce([{ oid: 'x' }]);
    ipcMock.lfsUnconfirmed.mockResolvedValueOnce(['a.bin']);
    confirmMock.mockResolvedValueOnce(true);

    await expect(commitBatchWithLfsGuard('/repo', commits)).resolves.toEqual([{ oid: 'x' }]);
    expect(ipcMock.commitBatch).toHaveBeenNthCalledWith(1, '/repo', commits, false);
    expect(ipcMock.commitBatch).toHaveBeenNthCalledWith(2, '/repo', commits, true);
  });

  it('stops quietly on cancel and never retries the batch', async () => {
    ipcMock.commitBatch.mockRejectedValueOnce(unconfirmed());
    ipcMock.lfsUnconfirmed.mockResolvedValueOnce(['a.bin']);
    confirmMock.mockResolvedValueOnce(false);

    await expect(commitBatchWithLfsGuard('/repo', [])).rejects.toMatchObject({ code: 'lfs_cancelled' });
    expect(ipcMock.commitBatch).toHaveBeenCalledTimes(1);
  });
});
