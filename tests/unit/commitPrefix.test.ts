import { describe, expect, it } from 'vitest';
import {
  COMMIT_PREFIX_MAX,
  DEFAULT_COMMIT_PREFIXES,
  GITMOJI,
  applyCommitPrefix,
} from '@darkmagicstudios/core';

describe('applyCommitPrefix', () => {
  it('returns the message unchanged when nothing is selected', () => {
    expect(applyCommitPrefix([], 'add worktrees')).toBe('add worktrees');
    expect(applyCommitPrefix(['', null, undefined], 'add worktrees')).toBe('add worktrees');
  });

  it('prepends a single prefix', () => {
    expect(applyCommitPrefix(['✨ feat'], 'add worktrees')).toBe('✨ feat: add worktrees');
  });

  it('joins multiple prefixes in list order', () => {
    expect(applyCommitPrefix(['feat', 'backend'], 'add worktrees')).toBe(
      'feat backend: add worktrees',
    );
  });

  it('skips blank selections among others', () => {
    expect(applyCommitPrefix(['', 'fix'], 'crash on launch')).toBe('fix: crash on launch');
  });

  it('keeps the body after a blank line', () => {
    expect(applyCommitPrefix(['feat'], 'add worktrees\n\nList, create and remove.')).toBe(
      'feat: add worktrees\n\nList, create and remove.',
    );
  });

  it('yields just the prefix when the summary is empty', () => {
    expect(applyCommitPrefix(['feat'], '')).toBe('feat');
    expect(applyCommitPrefix(['feat'], '   ')).toBe('feat');
  });
});

describe('commit prefix defaults', () => {
  it('caps the number of lists at three', () => {
    expect(COMMIT_PREFIX_MAX).toBe(3);
  });

  it('seeds a gitmoji type list', () => {
    expect(DEFAULT_COMMIT_PREFIXES).toHaveLength(1);
    expect(DEFAULT_COMMIT_PREFIXES[0].name).toBe('type');
    expect(DEFAULT_COMMIT_PREFIXES[0].values).toHaveLength(GITMOJI.length);
    expect(DEFAULT_COMMIT_PREFIXES[0].values[0]).toBe('✨ feat');
  });
});
