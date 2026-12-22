import type { LinearIssue } from '../linear/types';
import type { Task } from './types';

export function linearIssueToTask(issue: LinearIssue, groupName: string | null): Task {
  const status =
    issue.stateType === 'completed' || issue.stateType === 'canceled' ? 'done' : 'open';
  return {
    id: issue.id,
    key: issue.identifier,
    title: issue.title,
    status,
    url: issue.url || null,
    provider: 'linear',
    group: groupName ?? issue.projectId,
    description: issue.description,
    priority: issue.priority,
    labels: issue.labels,
    stateName: issue.stateName,
    branchName: issue.branchName,
    projectId: issue.projectId,
    stateType: issue.stateType,
  };
}

export function taskToLinearIssue(task: Task): LinearIssue | null {
  if (task.provider !== 'linear') return null;
  return {
    id: task.id,
    identifier: task.key ?? task.id,
    title: task.title,
    description: task.description ?? '',
    priority: task.priority ?? 0,
    url: task.url ?? '',
    branchName: task.branchName ?? '',
    stateName: task.stateName ?? '',
    stateType:
      task.stateType === 'backlog' ||
      task.stateType === 'unstarted' ||
      task.stateType === 'started' ||
      task.stateType === 'completed' ||
      task.stateType === 'canceled'
        ? task.stateType
        : task.status === 'done'
          ? 'completed'
          : 'unstarted',
    labels: task.labels ?? [],
    projectId: task.projectId ?? null,
    updatedAt: 0,
  };
}
