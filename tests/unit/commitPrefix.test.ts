import { describe, expect, it } from 'vitest';
import {
  COMMIT_PREFIX_MAX,
  DEFAULT_COMMIT_PREFIXES,
  GITMOJI,
  applyCommitPrefix,
  renderCommitPrefix,
  type CommitPrefixList,
} from '@darkmagicstudios/core';

const LISTS: CommitPrefixList[] = [
  { id: 'type', name: 'type', values: ['feat', 'fix'] },
  { id: 'scope', name: 'scope', values: ['backend', 'frontend'] },
];

describe('renderCommitPrefix', () => {
  it('returns nothing when no value is picked', () => {
    expect(renderCommitPrefix(LISTS, ['', ''], '')).toBe('');
    expect(renderCommitPrefix(LISTS, ['', ''], '<type>(<scope>):')).toBe('');
    expect(renderCommitPrefix([], [], '<type>')).toBe('');
  });

  it('joins picked values with a space and a colon when the template is blank', () => {
    expect(renderCommitPrefix(LISTS, ['feat', 'backend'], '')).toBe('feat backend:');
    expect(renderCommitPrefix(LISTS, ['', 'backend'], '')).toBe('backend:');
  });

  it('renders list names as tokens', () => {
    expect(renderCommitPrefix(LISTS, ['feat', 'backend'], '<type>(<scope>):')).toBe(
      'feat(backend):',
    );
  });

  it('reorders and reformats through the template', () => {
    expect(renderCommitPrefix(LISTS, ['feat', 'backend'], '[<scope>]<type>:')).toBe(
      '[backend]feat:',
    );
    expect(renderCommitPrefix(LISTS, ['feat', 'backend'], '<type>-')).toBe('feat-');
  });

  it('drops empty groups when a list is not picked', () => {
    expect(renderCommitPrefix(LISTS, ['feat', ''], '<type>(<scope>):')).toBe('feat:');
    expect(renderCommitPrefix(LISTS, ['', 'backend'], '[<scope>]<type>:')).toBe('[backend]:');
  });

  it('keeps unknown tokens literal', () => {
    expect(renderCommitPrefix(LISTS, ['feat', ''], '<type>:<ticket>')).toBe('feat:<ticket>');
  });

  it('matches tokens case-insensitively', () => {
    expect(renderCommitPrefix(LISTS, ['feat', 'backend'], '<Type>(<SCOPE>):')).toBe(
      'feat(backend):',
    );
  });
});

describe('applyCommitPrefix', () => {
  it('returns the message unchanged without a prefix', () => {
    expect(applyCommitPrefix('', 'add worktrees')).toBe('add worktrees');
    expect(applyCommitPrefix('   ', 'add worktrees')).toBe('add worktrees');
  });

  it('separates the prefix from the summary with a space', () => {
    expect(applyCommitPrefix('feat(backend):', 'add worktrees')).toBe(
      'feat(backend): add worktrees',
    );
  });

  it('glues when the prefix ends with a glue character', () => {
    expect(applyCommitPrefix('feat-', 'add worktrees')).toBe('feat-add worktrees');
    expect(applyCommitPrefix('feat/', 'add worktrees')).toBe('feat/add worktrees');
  });

  it('keeps a body after a blank line', () => {
    expect(applyCommitPrefix('feat:', 'add worktrees\n\nList, create and remove.')).toBe(
      'feat: add worktrees\n\nList, create and remove.',
    );
  });

  it('yields just the prefix when the summary is empty', () => {
    expect(applyCommitPrefix('feat:', '')).toBe('feat:');
    expect(applyCommitPrefix('feat:', '   ')).toBe('feat:');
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
