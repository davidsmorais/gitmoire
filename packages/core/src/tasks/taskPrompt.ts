import { linearIssuePrompt } from '../linear/prompt';
import type { LinearIssue } from '../linear/types';
import type { Task } from './types';

export function taskWorkPrompt(task: Task, linearIssue?: LinearIssue | null): string {
  if (task.provider === 'linear' && linearIssue) return linearIssuePrompt(linearIssue);
  const lines = [`Task: ${task.title}`];
  if (task.key) lines.unshift(`${task.key}: ${task.title}`);
  if (task.group) lines.push(`Group: ${task.group}`);
  if (task.description) {
    const body = task.description.length > 2000 ? `${task.description.slice(0, 2000)}…` : task.description;
    lines.push('', body);
  }
  if (task.url) lines.push('', task.url);
  return lines.join('\n');
}