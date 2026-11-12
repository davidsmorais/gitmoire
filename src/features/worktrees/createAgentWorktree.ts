import { parentDirectory, suggestWorktreePath } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

export const repoLabel = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export const createAgentWorktree = async (
  repoPath: string,
  branch: string,
  base: string | null = null,
): Promise<string> => {
  const directory = suggestWorktreePath(parentDirectory(repoPath), repoLabel(repoPath), branch);
  try {
    return (await ipc.worktreeAdd(repoPath, { directory, branch, createBranch: true, base })) || directory;
  } catch (firstError) {
    try {
      return (await ipc.worktreeAdd(repoPath, { directory, branch, createBranch: false, base: null })) || directory;
    } catch {
      throw firstError;
    }
  }
};
