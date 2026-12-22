import { taskToLinearIssue, type Task } from '@darkmagicstudios/core';
import { isTauri } from '@/core/ipc';

type BranchCreatedHook = (task: Task, branch: string, mainPath: string) => Promise<void>;

const branchCreatedHooks: Record<string, BranchCreatedHook> = {
  linear: async (task, branch, mainPath) => {
    if (!isTauri()) return;
    const issue = taskToLinearIssue(task);
    if (!issue) return;
    const { notifyLinearWorkStarted } = await import('@/features/linear/writebackActions');
    notifyLinearWorkStarted(issue, mainPath, branch);
  },
};

export async function runTaskBranchCreatedHook(task: Task, branch: string, mainPath: string): Promise<void> {
  const hook = branchCreatedHooks[task.provider];
  if (hook) await hook(task, branch, mainPath);
}
