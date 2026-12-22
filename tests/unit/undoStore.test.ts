import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/core/ipc', () => ({
  ipc: {
    repoInfo: vi.fn(),
    reset: vi.fn(),
    discardSnapshotRestore: vi.fn(),
    mergeSquashUndo: vi.fn(),
    branches: vi.fn(),
    checkout: vi.fn(),
    checkoutDetached: vi.fn(),
    reflogRestore: vi.fn(),
    deleteBranch: vi.fn(),
    createBranch: vi.fn(),
    renameBranch: vi.fn(),
    status: vi.fn(),
    discardSnapshots: vi.fn(),
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), warning: vi.fn() },
}));

vi.mock('@/shared/copy', () => ({
  failToast: vi.fn(),
}));

import { ipc } from '@/core/ipc';
import { useUndo } from '@/features/history/undoStore';

const snap = (headOid: string) => ({
  headRef: 'main' as string | null,
  headOid,
  detached: false,
});

describe('undoStore', () => {
  beforeEach(() => {
    useUndo.setState({ undoStack: [], redoStack: [] });
    vi.clearAllMocks();
  });

  it('recordHeadUndo undoes interactive rebase finish to the start tip', async () => {
    vi.mocked(ipc.repoInfo).mockResolvedValue({
      headBranch: 'main',
      headOid: 'after',
      isDetached: false,
      state: 'clean',
    } as Awaited<ReturnType<typeof ipc.repoInfo>>);
    vi.mocked(ipc.status).mockResolvedValue({
      branch: 'main',
      ahead: 0,
      behind: 0,
      files: [],
    });
    vi.mocked(ipc.reset).mockResolvedValue();
    useUndo.getState().recordHeadUndo(
      '/repo',
      'rebase',
      'Rebase',
      { headRef: 'main', headOid: 'start', detached: false },
      { headRef: 'main', headOid: 'after', detached: false },
    );

    const ok = await useUndo.getState().undo('/repo');
    expect(ok).toBe(true);
    expect(ipc.reset).toHaveBeenCalledWith('/repo', 'start', 'hard');
  });

  it('does not push discard undo entries onto the redo stack', async () => {
    vi.mocked(ipc.status).mockResolvedValue({
      branch: 'main',
      ahead: 0,
      behind: 0,
      files: [],
    });
    vi.mocked(ipc.discardSnapshotRestore).mockResolvedValue();

    useUndo.getState().recordDiscard('/repo', 'Discard line', 'snap-1', snap('aaa'));
    useUndo.setState((s) => ({
      undoStack: s.undoStack.map((e) => ({ ...e, after: snap('bbb') })),
    }));

    const ok = await useUndo.getState().undo('/repo');
    expect(ok).toBe(true);
    expect(useUndo.getState().redoStack).toHaveLength(0);
  });
});