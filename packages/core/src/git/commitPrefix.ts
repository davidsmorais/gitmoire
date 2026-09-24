import { joinCommitMessage, splitCommitMessage } from './commitMessage';
import { GITMOJI } from './gitmoji';

export interface CommitPrefixList {
  id: string;
  name: string;
  values: string[];
}

export const COMMIT_PREFIX_MAX = 3;

export const DEFAULT_COMMIT_PREFIXES: CommitPrefixList[] = [
  {
    id: 'type',
    name: 'type',
    values: GITMOJI.map((entry) => `${entry.emoji} ${entry.label}`),
  },
];

const EMPTY_GROUPS = /\(\s*\)|\[\s*\]|\{\s*\}/g;
const TOKEN = /<([^<>]+)>/g;
const GLUE = /[-/_.]$/;

export function renderCommitPrefix(
  lists: CommitPrefixList[],
  values: (string | null | undefined)[],
  template: string,
): string {
  const selected = lists.map((_, index) => (values[index] ?? '').trim());
  if (selected.every((value) => value.length === 0)) return '';
  const trimmedTemplate = template.trim();
  if (!trimmedTemplate) {
    const joined = selected.filter((value) => value.length > 0).join(' ');
    return joined ? `${joined}:` : '';
  }
  const byName = new Map<string, string>();
  lists.forEach((list, index) => {
    const name = list.name.trim().toLowerCase();
    if (name) byName.set(name, selected[index] ?? '');
  });
  return trimmedTemplate
    .replace(TOKEN, (token, name: string) => {
      const key = name.trim().toLowerCase();
      return byName.has(key) ? (byName.get(key) ?? '') : token;
    })
    .replace(EMPTY_GROUPS, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function applyCommitPrefix(prefix: string, message: string): string {
  const head = prefix.replace(/\s+$/, '');
  if (!head) return message;
  const separator = GLUE.test(head) ? '' : ' ';
  const { summary, body } = splitCommitMessage(message);
  const trimmed = summary.trim();
  return joinCommitMessage(trimmed ? `${head}${separator}${trimmed}` : head, body);
}
