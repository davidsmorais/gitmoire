import type { CommitInfo, RebaseTodoEntry } from './types';

export function editMessagePublishedHint(commit: CommitInfo): string | null {
  if (!commit.onRemote) return null;
  return 'Published on the remote — saving rewrites history and needs a force push';
}

export function editMessageBlocker(commit: CommitInfo): string | null {
  if (commit.refs.some((ref) => ref.kind === 'stash')) return 'Stash entries keep their message';
  if (commit.parents.length > 1) return 'Merge commits keep their message';
  if (commit.parents.length === 0) return 'The first commit has no parent to rewrite';
  return null;
}

export function buildRewordTodo(
  range: CommitInfo[],
  targetOid: string,
  message: string,
): RebaseTodoEntry[] {
  for (let i = 0; i < range.length - 1; i += 1) {
    if (range[i].parents[0] !== range[i + 1].oid) {
      throw new Error('the rebase range must be a linear newest-first list');
    }
  }
  if (!range.some((commit) => commit.oid === targetOid)) {
    throw new Error('the commit to reword is not part of the rebase range');
  }
  return [...range].reverse().map((commit) =>
    commit.oid === targetOid
      ? { oid: commit.oid, action: 'reword' as const, message }
      : { oid: commit.oid, action: 'pick' as const },
  );
}
