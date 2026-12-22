import { describe, expect, it } from 'vitest';
import {
  buildRewordTodo,
  editMessageBlocker,
  editMessagePublishedHint,
  type CommitInfo,
} from '@darkmagicstudios/core';

const sig = { name: 'Test', email: 't@example.com', time: 0 };

function commit(oid: string, parents: string[] = [], overrides: Partial<CommitInfo> = {}): CommitInfo {
  return {
    oid,
    shortOid: oid.slice(0, 8),
    summary: `commit ${oid}`,
    body: '',
    author: sig,
    committer: sig,
    parents,
    refs: [],
    isHead: false,
    onRemote: false,
    hasSignature: false,
    ...overrides,
  };
}

describe('buildRewordTodo', () => {
  it('rewrites the target and picks its descendants oldest-first', () => {
    const range = [commit('c3', ['c2']), commit('c2', ['c1']), commit('c1', ['base'])];
    expect(buildRewordTodo(range, 'c1', 'one reworded')).toEqual([
      { oid: 'c1', action: 'reword', message: 'one reworded' },
      { oid: 'c2', action: 'pick' },
      { oid: 'c3', action: 'pick' },
    ]);
  });

  it('rewrites HEAD when the target is the newest commit of the range', () => {
    const range = [commit('c2', ['c1']), commit('c1', ['base'])];
    expect(buildRewordTodo(range, 'c2', 'newest')).toEqual([
      { oid: 'c1', action: 'pick' },
      { oid: 'c2', action: 'reword', message: 'newest' },
    ]);
  });

  it('leaves the range untouched and keeps the new message verbatim', () => {
    const range = [commit('c1', ['base'])];
    const message = 'feat: keep\n\nBody with trailing spaces  \n';
    expect(buildRewordTodo(range, 'c1', message)).toEqual([
      { oid: 'c1', action: 'reword', message },
    ]);
    expect(range).toEqual([commit('c1', ['base'])]);
  });

  it('rejects a target outside the range', () => {
    expect(() => buildRewordTodo([commit('c1', ['base'])], 'other', 'x')).toThrow(
      'not part of the rebase range',
    );
  });

  it('rejects an empty range', () => {
    expect(() => buildRewordTodo([], 'c1', 'x')).toThrow('not part of the rebase range');
  });

  it('accepts a single-commit range without an ordering check', () => {
    expect(buildRewordTodo([commit('root')], 'root', 'fresh')).toEqual([
      { oid: 'root', action: 'reword', message: 'fresh' },
    ]);
  });

  it('rejects a range that is not newest-first and linear', () => {
    const oldestFirst = [commit('c1', ['base']), commit('c2', ['c1'])];
    expect(() => buildRewordTodo(oldestFirst, 'c1', 'x')).toThrow(/newest-first/);
  });

  it('rejects a range with a gap where an ancestor is missing', () => {
    const gapped = [commit('c3', ['c2']), commit('c1', ['base'])];
    expect(() => buildRewordTodo(gapped, 'c1', 'x')).toThrow(/newest-first/);
  });
});

describe('editMessageBlocker', () => {
  it('allows a published commit with a force-push hint elsewhere', () => {
    expect(editMessageBlocker(commit('c1', ['base'], { onRemote: true }))).toBeNull();
    expect(editMessagePublishedHint(commit('c1', ['base'], { onRemote: true }))).toContain(
      'force push',
    );
  });

  it('blocks a stash entry', () => {
    const stashRef = { kind: 'stash' as const, name: 'stash@{0}', shorthand: 'WIP' };
    expect(editMessageBlocker(commit('c1', ['base'], { refs: [stashRef] }))).toBe(
      'Stash entries keep their message',
    );
  });

  it('blocks a merge commit', () => {
    expect(editMessageBlocker(commit('c1', ['p1', 'p2']))).toBe('Merge commits keep their message');
  });

  it('blocks a root commit', () => {
    expect(editMessageBlocker(commit('c1', []))).toBe('The first commit has no parent to rewrite');
  });

  it('allows an ordinary commit', () => {
    expect(editMessageBlocker(commit('c1', ['base']))).toBeNull();
  });

  it('prefers the stash reason over merge and published flags', () => {
    const stashRef = { kind: 'stash' as const, name: 'stash@{0}', shorthand: 'WIP' };
    expect(
      editMessageBlocker(commit('c1', ['p1', 'p2'], { onRemote: true, refs: [stashRef] })),
    ).toBe('Stash entries keep their message');
  });

  it('prefers the stash reason over the merge reason', () => {
    const stashRef = { kind: 'stash' as const, name: 'stash@{0}', shorthand: 'WIP' };
    expect(editMessageBlocker(commit('c1', ['p1', 'p2'], { refs: [stashRef] }))).toBe(
      'Stash entries keep their message',
    );
  });
});
