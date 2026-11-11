import { parentDirectory, suggestWorktreePath } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

export const repoLabel = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

/** Creates a worktree for `branch` next to the repo (new branch, falling back to an existing one). */
export const createAgentWorktree = async (repoPath: string, branch: string): Promise<string> => {
  const directory = suggestWorktreePath(parentDirectory(repoPath), repoLabel(repoPath), branch);
  try {
    return (await ipc.worktreeAdd(repoPath, { directory, branch, createBranch: true, base: null })) || directory;
  } catch (firstError) {
    try {
      return (await ipc.worktreeAdd(repoPath, { directory, branch, createBranch: false, base: null })) || directory;
    } catch {
      throw firstError;
    }
  }
};
