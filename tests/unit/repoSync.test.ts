import { describe, expect, it } from 'vitest';
import type { FileStatus, RepositoryInfo, StatusSummary } from '@darkmagicstudios/core';
import { repoSyncLabel, repoSyncTone, REPO_SYNC_TEXT } from '@/shared/repoSync';

const repo = (state: RepositoryInfo['state'] = 'clean'): RepositoryInfo => ({
  path: '/work/app',
  name: 'app',
  headBranch: 'main',
  headOid: 'abc',
  isDetached: false,
  isBare: false,
  state,
  squashPending: false,
  isWorktree: false,
  mainPath: null,
});

const status = (overrides: Partial<StatusSummary> = {}): StatusSummary => ({
  files: [],
  branch: 'main',
  ahead: 0,
  behind: 0,
  ...overrides,
});

const modifiedFile: FileStatus = { path: 'src/app.ts', origPath: null, staged: null, unstaged: 'modified' };

describe('repoSyncTone', () => {
  it('flags a rebase or merge in progress before anything else', () => {
    const divergedAndDirty = status({
      files: [modifiedFile],
      ahead: 2,
      behind: 3,
    });
    expect(repoSyncTone(repo('rebase'), divergedAndDirty)).toBe('busy');
    expect(repoSyncTone(repo('merge'), divergedAndDirty)).toBe('busy');
    expect(repoSyncTone(repo('cherrypick'), status())).toBe('busy');
  });

  it('flags divergence from the remote branch', () => {
    expect(repoSyncTone(repo(), status({ ahead: 2 }))).toBe('syncing');
    expect(repoSyncTone(repo(), status({ behind: 5 }))).toBe('syncing');
    expect(repoSyncTone(repo(), status({ ahead: 1, behind: 1 }))).toBe('syncing');
  });

  it('flags uncommitted changes', () => {
    expect(repoSyncTone(repo(), status({ files: [modifiedFile] }))).toBe('dirty');
    expect(repoSyncTone(repo(), status({ files: [modifiedFile, { ...modifiedFile, path: 'b.ts' }] }))).toBe(
      'dirty',
    );
  });

  it('reports synced when clean, up to date, and fully pushed', () => {
    expect(repoSyncTone(repo(), status())).toBe('synced');
  });

  it('treats missing data as uncommitted changes, not synced', () => {
    expect(repoSyncTone(repo(), null)).toBe('dirty');
    expect(repoSyncTone(null, status())).toBe('dirty');
    expect(repoSyncTone(null, null)).toBe('dirty');
  });

  it('keeps the requested color order across the tone table', () => {
    expect(REPO_SYNC_TEXT).toEqual({
      busy: 'text-danger',
      syncing: 'text-info',
      dirty: 'text-warning',
      synced: 'text-primary',
    });
  });
});

describe('repoSyncLabel', () => {
  it('names each state', () => {
    expect(repoSyncLabel('busy')).toBe('Rebase or merge in progress');
    expect(repoSyncLabel('syncing')).toBe('Out of sync with the remote branch');
    expect(repoSyncLabel('dirty')).toBe('Uncommitted changes');
    expect(repoSyncLabel('synced')).toBe('Pushed and synced with the remote branch');
  });
});
