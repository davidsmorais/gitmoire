import type { IssueInfo } from './types';

const SLUG_MAX = 48;

export function slugifyIssueTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
  return slug || 'issue';
}

export function suggestForgeBranchName(issue: IssueInfo): string {
  return `issue-${issue.number}/${slugifyIssueTitle(issue.title)}`;
}

export function forgeIssuePrompt(issue: IssueInfo, body?: string): string {
  const lines = [`Work on issue #${issue.number}: ${issue.title}`, ''];
  if (issue.assignees.length > 0) lines.push(`Assignees: ${issue.assignees.join(', ')}`);
  if (issue.labels.length > 0) lines.push(`Labels: ${issue.labels.join(', ')}`);
  const text = (body ?? '').trim();
  if (text) {
    lines.push('', text.length > 2000 ? `${text.slice(0, 2000)}…` : text);
  }
  if (issue.url) lines.push('', `Issue: ${issue.url}`);
  return lines.join('\n');
}
