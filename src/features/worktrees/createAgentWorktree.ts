import { suggestWorktreeLocation } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';

export const repoLabel = (path: string): string => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

async function mainRepoPath(repoPath: string): Promise<string> {
  try {
    const info = await ipc.repoInfo(repoPath);
    return info.mainPath ?? info.path;
  } catch {
    return repoPath;
  }
}

export const createAgentWorktree = async (
  repoPath: string,
  branch: string,
  base: string | null = null,
): Promise<string> => {
  const worktreeRoot = useSettings.getState().worktreeRoot;
  const directory = suggestWorktreeLocation(worktreeRoot, await mainRepoPath(repoPath), branch);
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
