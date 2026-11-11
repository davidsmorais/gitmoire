import { describe, expect, it, vi, beforeEach } from 'vitest';

describe('releaseOrchestraWorktree', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.doMock('@/core/ipc', () => ({
      ipc: {
        repoInfo: vi.fn(async (path: string) =>
          path === '/wt'
            ? { isWorktree: true, mainPath: '/main' }
            : { isWorktree: false, mainPath: null },
        ),
        worktrees: vi.fn(async () => [
          { name: 'wt', path: '/wt', isMain: false, isMissing: false, isDirty: false },
        ]),
        worktreeRemove: vi.fn(async () => undefined),
      },
    }));
    vi.doMock('@/features/repository/store', () => ({
      useRepo: { getState: () => ({ repo: { path: '/main', mainPath: null }, refresh: vi.fn() }) },
    }));
    vi.doMock('@/features/ui/store', () => ({
      useUi: { getState: () => ({ closeRepoTab: vi.fn() }) },
    }));
    vi.doMock('@/features/terminal/sessions', () => ({ killTerminalSession: vi.fn() }));
    vi.doMock('@/features/agents/store', () => ({
      useAgents: { getState: () => ({ closeAllForRepo: vi.fn() }) },
    }));
    vi.doMock('sonner', () => ({ toast: { success: vi.fn() } }));
    vi.doMock('@/shared/copy', () => ({ failToast: vi.fn() }));
    vi.doMock('@/features/graph/store', () => ({
      useGraph: { getState: () => ({ reload: vi.fn() }) },
    }));
  });

  it('removes a clean linked worktree after orchestra agents finish', async () => {
    const { releaseOrchestraWorktree } = await import('@/features/worktrees/worktreeCleanup');
    const { ipc } = await import('@/core/ipc');
    await releaseOrchestraWorktree('/wt');
    expect(ipc.worktreeRemove).toHaveBeenCalledWith('/main', 'wt', false);
  });

  it('skips paths that are not linked worktrees', async () => {
    const { releaseOrchestraWorktree } = await import('@/features/worktrees/worktreeCleanup');
    const { ipc } = await import('@/core/ipc');
    await releaseOrchestraWorktree('/main');
    expect(ipc.worktreeRemove).not.toHaveBeenCalled();
  });
});
