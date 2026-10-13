import { linearPriorityLabel, type LinearIssue } from './types';

const SLUG_MAX = 48;

export function slugifyLinearTitle(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
  return slug || 'issue';
}

export function suggestLinearBranchName(issue: LinearIssue): string {
  if (issue.branchName) return issue.branchName;
  const prefix = issue.identifier.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `${prefix}/${slugifyLinearTitle(issue.title)}`;
}

export function linearIssuePrompt(issue: LinearIssue): string {
  const lines = [
    `Work on Linear ${issue.identifier}: ${issue.title}`,
    '',
    `Priority: ${linearPriorityLabel(issue.priority)}`,
  ];
  if (issue.stateName) lines.push(`State: ${issue.stateName}`);
  if (issue.labels.length > 0) lines.push(`Labels: ${issue.labels.join(', ')}`);
  if (issue.description) {
    lines.push('', issue.description.length > 2000 ? `${issue.description.slice(0, 2000)}…` : issue.description);
  }
  if (issue.url) lines.push('', `Linear: ${issue.url}`);
  return lines.join('\n');
}
