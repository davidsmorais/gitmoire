import type { RepositoryInfo, StatusSummary } from '@darkmagicstudios/core';

export type RepoSyncTone = 'busy' | 'syncing' | 'dirty' | 'synced';

export function repoSyncTone(
  repo: RepositoryInfo | null,
  status: StatusSummary | null,
): RepoSyncTone {
  if (!repo || !status) return 'dirty';
  if (repo.state !== 'clean') return 'busy';
  if (status.ahead > 0 || status.behind > 0) return 'syncing';
  if (status.files.length === 0) return 'synced';
  return 'dirty';
}

export function repoSyncLabel(tone: RepoSyncTone): string {
  switch (tone) {
    case 'busy':
      return 'Rebase or merge in progress';
    case 'syncing':
      return 'Out of sync with the remote branch';
    case 'dirty':
      return 'Uncommitted changes';
    case 'synced':
      return 'Pushed and synced with the remote branch';
  }
}

export const REPO_SYNC_TEXT: Record<RepoSyncTone, string> = {
  busy: 'text-danger',
  syncing: 'text-info',
  dirty: 'text-warning',
  synced: 'text-primary',
};
