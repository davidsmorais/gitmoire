import {
  applyBranchTemplate,
  uniquifyBranchName,
  type Task,
} from '@darkmagicstudios/core';
import { toast } from 'sonner';
import { ipc, isTauri } from '@/core/ipc';
import { useUndo } from '@/features/history/undoStore';
import { normalizeRepoPath } from '@/features/home/projectsStore';
import { useRepo } from '@/features/repository/store';
import { DEFAULT_TASK_BRANCH_TEMPLATE, useSettings } from '@/features/settings/store';

export function taskBranchTrackingKey(mainRepoPath: string, branch: string): string {
  return `${normalizeRepoPath(mainRepoPath)}\0${branch.trim()}`;
}

export function recordTaskBranchLink(mainRepoPath: string, branch: string, task: Pick<Task, 'provider' | 'id' | 'key'>) {
  const key = taskBranchTrackingKey(mainRepoPath, branch);
  useSettings.getState().setTaskBranchFor(key, {
    provider: task.provider,
    taskId: task.id,
    key: task.key,
    linkedAt: Date.now(),
  });
}

export function suggestBranchNameForTask(task: Task): string {
  const template = useSettings.getState().taskBranchTemplate || DEFAULT_TASK_BRANCH_TEMPLATE;
  return applyBranchTemplate(template, task);
}

export async function createBranchFromTask(task: Task): Promise<{ branch: string; created: boolean }> {
  const repo = useRepo.getState().repo;
  if (!repo?.path) throw new Error('Open a repository first.');
  const base = suggestBranchNameForTask(task);
  const branches = await ipc.branches(repo.path);
  const names = new Set(branches.map((entry) => entry.name));
  const branch = uniquifyBranchName(base, (name) => names.has(name));
  const created = !names.has(branch);
  if (created) {
    await useUndo.getState().tracked({
      path: repo.path,
      kind: 'branchCreate',
      label: `create branch ${branch}`,
      extra: { branch, oid: repo.headOid ?? '' },
      action: () => ipc.createBranch(repo.path, branch, repo.headOid ?? null, false),
    });
  }
  await useUndo.getState().tracked({
    path: repo.path,
    kind: 'checkout',
    label: `checkout ${branch}`,
    action: () => ipc.checkout(repo.path, branch),
  });
  const mainPath = repo.mainPath ?? repo.path;
  recordTaskBranchLink(mainPath, branch, task);
  toast.success(created ? `Created and checked out ${branch}` : `Checked out existing branch ${branch}`);
  if (task.provider === 'linear' && isTauri()) {
    const { notifyLinearWorkStarted } = await import('@/features/linear/writebackActions');
    const issues = await import('@/features/linear/store');
    const linearIssues = Object.values(issues.useLinear.getState().issuesByProject).flat();
    const match = linearIssues.find((issue) => issue.id === task.id);
    if (match) notifyLinearWorkStarted(match, mainPath, branch);
  }
  return { branch, created };
}