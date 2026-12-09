import { describe, expect, it } from 'vitest';
import { globalCandidatePaths, sanitizeSelection } from '@/features/stats/globalScope';

const main = 'C:\\dev\\app';
const tree = 'C:\\dev\\app-wt';
const map = { [tree]: main };

describe('globalCandidatePaths', () => {
  it('drops worktree paths and keeps the main repo once', () => {
    expect(globalCandidatePaths(main, [tree, 'C:\\dev\\other'], map, [tree])).toEqual([main, 'C:\\dev\\other']);
  });

  it('maps a worktree-only entry to its main repo', () => {
    expect(globalCandidatePaths(tree, [], map, [tree])).toEqual([main]);
    expect(globalCandidatePaths(null, [tree], map, [tree])).toEqual([main]);
  });

  it('dedupes across separators, case and trailing slashes', () => {
    expect(globalCandidatePaths('C:/dev/app/', ['c:\\dev\\APP', 'C:\\dev\\x\\'], {}, [])).toEqual([
      'C:/dev/app/',
      'C:\\dev\\x\\',
    ]);
  });

  it('matches worktree paths regardless of separators', () => {
    expect(globalCandidatePaths(null, ['C:/dev/app-wt/'], map, [tree])).toEqual([main]);
  });

  it('drops a worktree tab with no known main repo', () => {
    expect(globalCandidatePaths(null, ['C:\\dev\\orphan', 'C:\\dev\\keep'], {}, ['C:\\dev\\orphan'])).toEqual([
      'C:\\dev\\keep',
    ]);
  });
});

describe('sanitizeSelection', () => {
  const candidates = [main, 'C:\\dev\\other', 'C:\\dev\\third'];

  it('keeps null as null', () => {
    expect(sanitizeSelection(null, candidates, map, [tree])).toBeNull();
  });

  it('maps worktree selections to the main repo', () => {
    expect(sanitizeSelection([tree], candidates, map, [tree])).toEqual([main]);
  });

  it('drops entries that are not candidates', () => {
    expect(sanitizeSelection([main, 'C:\\dev\\gone'], candidates, map, [tree])).toEqual([main]);
  });

  it('collapses to null when nothing valid or everything is selected', () => {
    expect(sanitizeSelection(['C:\\dev\\gone'], candidates, map, [tree])).toBeNull();
    expect(sanitizeSelection(candidates, candidates, map, [tree])).toBeNull();
  });

  it('returns candidate-form paths for separator variants', () => {
    expect(sanitizeSelection(['c:/dev/OTHER/'], candidates, map, [tree])).toEqual(['C:\\dev\\other']);
  });
});
