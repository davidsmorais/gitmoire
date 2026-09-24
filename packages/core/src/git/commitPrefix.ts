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

export function applyCommitPrefix(
  values: (string | null | undefined)[],
  message: string,
): string {
  const prefix = values
    .map((value) => value?.trim() ?? '')
    .filter((value) => value.length > 0)
    .join(' ');
  if (!prefix) return message;
  const { summary, body } = splitCommitMessage(message);
  const trimmed = summary.trim();
  return joinCommitMessage(trimmed ? `${prefix}: ${trimmed}` : prefix, body);
}
