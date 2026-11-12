import { describe, expect, it, vi } from 'vitest';

const worktreeAdd = vi.hoisted(() => vi.fn());

vi.mock('@/core/ipc', () => ({ ipc: { worktreeAdd } }));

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
  it('creates the agent branch from the chosen base branch', async () => {
    worktreeAdd.mockReset();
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
    worktreeAdd.mockReset();
    worktreeAdd.mockResolvedValue('/tmp/repo-agent');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234');
    expect(worktreeAdd).toHaveBeenCalledWith(
      '/tmp/repo',
      expect.objectContaining({ branch: 'agent/claude-1234', createBranch: true, base: null }),
    );
  });

  it('falls back to checking out an existing branch', async () => {
    worktreeAdd.mockReset();
    worktreeAdd.mockRejectedValueOnce(new Error('branch exists'));
    worktreeAdd.mockResolvedValueOnce('/tmp/repo-agent');
    await createAgentWorktree('/tmp/repo', 'agent/claude-1234', 'main');
    expect(worktreeAdd).toHaveBeenLastCalledWith(
      '/tmp/repo',
      expect.objectContaining({ branch: 'agent/claude-1234', createBranch: false, base: null }),
    );
  });
});
