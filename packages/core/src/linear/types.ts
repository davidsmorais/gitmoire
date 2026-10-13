export interface LinearProject {
  id: string;
  name: string;
}

export type LinearIssueStateType = 'backlog' | 'unstarted' | 'started' | 'completed' | 'canceled';

export interface LinearIssue {
  id: string;
  identifier: string;
  title: string;
  description: string;
  priority: number;
  url: string;
  branchName: string;
  stateName: string;
  stateType: LinearIssueStateType;
  labels: string[];
  projectId: string | null;
  updatedAt: number;
}

export const LINEAR_PRIORITY_LABELS: Record<number, string> = {
  0: 'No priority',
  1: 'Urgent',
  2: 'High',
  3: 'Medium',
  4: 'Low',
};

export function linearPriorityLabel(priority: number): string {
  return LINEAR_PRIORITY_LABELS[priority] ?? 'No priority';
}

export function linearPriorityRank(priority: number): number {
  if (priority >= 1 && priority <= 4) return priority;
  return 5;
}
