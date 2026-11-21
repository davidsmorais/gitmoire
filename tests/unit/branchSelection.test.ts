import { describe, expect, it } from 'vitest';
import {
  collectFolderBranches,
  rangeSelection,
  toggleSelection,
} from '@/features/sidebar/branchSelection';

describe('rangeSelection', () => {
  const ordered = ['main', 'feat/a', 'feat/b', 'fix/c'];

  it('selects the inclusive range between anchor and target in either direction', () => {
    expect(rangeSelection(ordered, 'main', 'fix/c').names).toEqual([
      'main',
      'feat/a',
      'feat/b',
      'fix/c',
    ]);
    expect(rangeSelection(ordered, 'fix/c', 'feat/a').names).toEqual(['feat/a', 'feat/b', 'fix/c']);
  });

  it('keeps the original anchor so the range can grow', () => {
    const first = rangeSelection(ordered, null, 'feat/a');
    expect(first.anchor).toBe('feat/a');
    const second = rangeSelection(ordered, first.anchor, 'fix/c');
    expect(second.anchor).toBe('feat/a');
    expect(second.names).toEqual(['feat/a', 'feat/b', 'fix/c']);
  });

  it('falls back to a single selection when the anchor is gone', () => {
    expect(rangeSelection(ordered, 'gone', 'feat/b')).toEqual({
      names: ['feat/b'],
      anchor: 'feat/b',
    });
  });
});

describe('toggleSelection', () => {
  it('adds and removes names without mutating the input', () => {
    const base = new Set(['main']);
    const added = toggleSelection(base, 'feat/a');
    expect(added.has('feat/a')).toBe(true);
    expect(base.has('feat/a')).toBe(false);
    expect(toggleSelection(added, 'main').has('main')).toBe(false);
  });
});

describe('collectFolderBranches', () => {
  const branches = [
    { name: 'feat' },
    { name: 'feat/a' },
    { name: 'feat/a/deep' },
    { name: 'fixup/feat/a' },
    { name: 'main' },
  ];

  it('collects only branches under the folder prefix', () => {
    expect(collectFolderBranches(branches, 'feat')).toEqual(['feat/a', 'feat/a/deep']);
    expect(collectFolderBranches(branches, 'feat/a')).toEqual(['feat/a/deep']);
    expect(collectFolderBranches(branches, 'main')).toEqual([]);
  });
});
