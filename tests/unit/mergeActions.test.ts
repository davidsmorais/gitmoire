import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/copy', () => ({ failToast: vi.fn() }));
vi.mock('@/shared/toastOutcome', () => ({ toastOutcome: vi.fn() }));

vi.mock('@/core/ipc', () => ({
  ipc: {
    repoInfo: vi.fn(),
    checkout: vi.fn(),
    merge: vi.fn(),
  },
}));

const { tracked, setState } = vi.hoisted(() => ({
  tracked: vi.fn(),
  setState: vi.fn(),
}));

vi.mock('@/features/history/undoStore', () => ({
  useUndo: {
    getState: () => ({ tracked }),
    setState,
  },
}));

vi.mock('@/features/repository/store', () => ({
  useRepo: {
    getState: () => ({
      repo: { path: '/repo', headBranch: 'main' },
    }),
  },
}));

import { ipc } from '@/core/ipc';
import { runMergeSequence } from '@/features/repository/mergeActions';

describe('runMergeSequence squash undo token', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tracked.mockImplementation(async ({ action }) => action());
    vi.mocked(ipc.repoInfo).mockResolvedValue({
      headBranch: 'main',
      headOid: 'abc',
      isDetached: false,
      state: 'clean',
    } as Awaited<ReturnType<typeof ipc.repoInfo>>);
  });

  it('does not replace an existing squash undo token when the new squash conflicts', async () => {
    vi.mocked(ipc.merge).mockResolvedValue({
      status: 'conflicts',
      message: 'conflicts',
    });

    await runMergeSequence('feature', 'main', false, true);

    expect(setState).not.toHaveBeenCalled();
  });

  it('stores the undo token on a successful squash merge', async () => {
    vi.mocked(ipc.merge).mockResolvedValue({
      status: 'squash',
      message: 'ok',
      undoToken: 'refs/gitmoire/squash-undo/new',
    });

    await runMergeSequence('feature', 'main', false, true);

    expect(setState).toHaveBeenCalledTimes(1);
    const updater = setState.mock.calls[0]?.[0] as (state: {
      undoStack: { kind: string; repoPath: string; extra: { undoToken?: string } }[];
    }) => { undoStack: typeof state.undoStack };
    const next = updater({
      undoStack: [{ kind: 'squashMerge', repoPath: '/repo', extra: {} }],
    });
    expect(next.undoStack[0]?.extra.undoToken).toBe('refs/gitmoire/squash-undo/new');
  });
});
