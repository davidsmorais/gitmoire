import { slugifyTaskTitle } from './slug';
import type { Task } from './types';

const BRANCH_MAX = 200;

export function gitRefSegment(input: string): string {
  const cleaned = input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[@{~\^:?*\[\]\\ \t]/g, '-')
    .replace(/\.lock$/i, '-lock')
    .replace(/\.\./g, '-')
    .replace(/\/+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^\.+|\.+$/g, '');
  return cleaned || 'task';
}

export function applyBranchTemplate(template: string, task: Pick<Task, 'key' | 'title' | 'id'>): string {
  const idToken = task.key?.trim() || task.id.trim() || 'task';
  const slugToken = slugifyTaskTitle(task.title);
  let pattern = template;
  if (!task.key?.trim() && idToken === slugToken) {
    pattern = pattern.replace(/\{id\}-\{slug\}/g, '{id}').replace(/\{slug\}-\{id\}/g, '{id}');
  }
  const rendered = pattern
    .replace(/\{id\}/g, idToken)
    .replace(/\{slug\}/g, slugToken)
    .replace(/\{key\}/g, task.key?.trim() ?? '')
    .split('/')
    .map((segment) => gitRefSegment(segment))
    .filter(Boolean)
    .join('/');
  const compact = rendered.replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  if (!compact) return 'task';
  if (compact.length <= BRANCH_MAX) return compact;
  const parts = compact.split('/');
  if (parts.length > 1) {
    const head = parts.slice(0, -1).join('/');
    const tailBudget = Math.max(8, BRANCH_MAX - head.length - 1);
    return `${head}/${parts[parts.length - 1].slice(0, tailBudget)}`.slice(0, BRANCH_MAX);
  }
  return compact.slice(0, BRANCH_MAX);
}

export function uniquifyBranchName(base: string, exists: (name: string) => boolean): string {
  if (!exists(base)) return base;
  let index = 2;
  while (index < 10_000) {
    const suffix = `-${index}`;
    const trimmed = base.slice(0, Math.max(1, BRANCH_MAX - suffix.length)).replace(/-+$/g, '');
    const candidate = `${trimmed}${suffix}`;
    if (!exists(candidate)) return candidate;
    index += 1;
  }
  return `${base.slice(0, BRANCH_MAX - 12)}-${Date.now()}`.slice(0, BRANCH_MAX);
}
