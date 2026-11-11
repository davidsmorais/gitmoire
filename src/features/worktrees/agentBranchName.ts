import { slugify } from '@/features/orchestra/prompts';

export const shortId = (): string => Math.random().toString(36).slice(2, 6).padEnd(4, '0');

export const suggestAgentBranch = (name: string, id: string = shortId()): string =>
  `agent/${slugify(name) || 'agent'}-${id}`;

export const suggestOrchestratorBranch = (task: string, id: string = shortId()): string => {
  const words = task.trim().split(/\s+/).slice(0, 4).join(' ');
  return `orchestrator/${slugify(words).slice(0, 30).replace(/-+$/g, '') || 'run'}-${id}`;
};

/** Returns an error message, or null when `name` is a usable git branch name. */
export const branchNameError = (name: string): string | null => {
  const n = name.trim();
  if (!n) return 'Enter a branch name';
  if (n.startsWith('-')) return 'Cannot start with "-"';
  if (n === '@') return 'Invalid name';
  if (/[\s~^:?*[\\]/.test(n) || [...n].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) {
    return 'Contains invalid characters';
  }
  if (n.includes('..') || n.includes('@{') || n.includes('//')) return 'Contains invalid sequence';
  if (n.startsWith('/') || n.endsWith('/') || n.endsWith('.')) return 'Invalid start or end';
  if (n.split('/').some((part) => part.startsWith('.') || part.endsWith('.lock'))) return 'Invalid path segment';
  return null;
};
