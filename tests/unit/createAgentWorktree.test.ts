import { beforeEach, describe, expect, it, vi } from 'vitest';

const worktreeAdd = vi.hoisted(() => vi.fn());
const repoInfo = vi.hoisted(() => vi.fn());
const worktreeRoot = vi.hoisted(() => ({ value: null as string | null }));

vi.mock('@/core/ipc', () => ({ ipc: { worktreeAdd, repoInfo } }));
vi.mock('@/features/settings/store', () => ({
  useSettings: { getState: () => ({ worktreeRoot: worktreeRoot.value }) },
}));

import { createAgentWorktree, repoLabel } from '@/features/worktrees/createAgentWorktree';

describe('repoLabel', () => {
  it('takes the last segment of a Windows path', () => {
    expect(repoLabel('C:\\dev\\gitmoire')).toBe('gitmoire');
    expect(repoLabel('C:\\dev\\gitmoire\\')).toBe('gitmoire');
  });

  it('takes the last segment of a POSIX path', () => {
    expect(repoLabel('/home/dev/gitmoire')).toBe('gitmoire');
    expect(repoLabel('/home/dev/gitmoire/')).toBe('gitmoire');
  });
});

describe('createAgentWorktree', () => {
  beforeEach(() => {
    worktreeAdd.mockReset();
    repoInfo.mockReset();
    repoInfo.mockResolvedValue({ path: '/tmp/repo', mainPath: null });
    worktreeRoot.value = null;
  });

  it('creates the agent branch from the chosen base branch', async () => {
    worktreeAdd.mockResolvedValue('/tmp/repo-agent');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234', 'origin/main');
    expect(worktreeAdd).toHaveBeenCalledTimes(1);
    expect(worktreeAdd).toHaveBeenCalledWith(
      '/tmp/repo',
      expect.objectContaining({
        branch: 'agent/claude-1234',
        createBranch: true,
        base: 'origin/main',
      }),
    );
  });

  it('keeps the current HEAD when no base is given', async () => {
    worktreeAdd.mockResolvedValue('/tmp/repo-agent');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234');
    expect(worktreeAdd).toHaveBeenCalledWith(
      '/tmp/repo',
      expect.objectContaining({ branch: 'agent/claude-1234', createBranch: true, base: null }),
    );
  });

  it('creates the folder beside the repository when no root is configured', async () => {
    worktreeAdd.mockResolvedValue('/tmp/repo-agent-claude-1234');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234');
    expect(worktreeAdd).toHaveBeenCalledWith(
      '/tmp/repo',
      expect.objectContaining({ directory: '/tmp/repo-agent-claude-1234' }),
    );
  });

  it('uses the configured worktrees folder and groups it per repository', async () => {
    worktreeRoot.value = '/wt';
    repoInfo.mockResolvedValue({ path: '/tmp/repo', mainPath: null });
    worktreeAdd.mockResolvedValue('/wt/repo/agent-claude-1234');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234');
    expect(worktreeAdd).toHaveBeenCalledWith(
      '/tmp/repo',
      expect.objectContaining({ directory: '/wt/repo/agent-claude-1234' }),
    );
  });

  it('groups worktrees under the main repository when started from a worktree', async () => {
    worktreeRoot.value = '/wt';
    repoInfo.mockResolvedValue({ path: '/wt/repo/feature-a', mainPath: '/tmp/repo' });
    worktreeAdd.mockResolvedValue('/wt/repo/agent-claude-1234');
    await createAgentWorktree('/wt/repo/feature-a', 'agent/claude-1234');
    expect(worktreeAdd).toHaveBeenCalledWith(
      '/wt/repo/feature-a',
      expect.objectContaining({ directory: '/wt/repo/agent-claude-1234' }),
    );
  });

  it('falls back to checking out an existing branch', async () => {
    worktreeAdd.mockRejectedValueOnce(new Error('branch exists'));
    worktreeAdd.mockResolvedValueOnce('/tmp/repo-agent');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234', 'main');
    expect(worktreeAdd).toHaveBeenLastCalledWith(
      '/tmp/repo',
      expect.objectContaining({ branch: 'agent/claude-1234', createBranch: false, base: null }),
    );
  });
});
