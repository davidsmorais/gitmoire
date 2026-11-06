import { describe, expect, it } from 'vitest';
import { findTextMatches } from '@/shared/findText';
import {
  buildSearchRanges,
  findConflictMatches,
  type ConflictSearchRow,
} from '@/features/conflicts/conflictSearch';

describe('findTextMatches', () => {
  it('finds every non-overlapping occurrence', () => {
    expect(findTextMatches('one two one', 'one', true)).toEqual([
      { start: 0, end: 3 },
      { start: 8, end: 11 },
    ]);
  });

  it('ignores case unless asked', () => {
    expect(findTextMatches('One ONE one', 'one', false)).toEqual([
      { start: 0, end: 3 },
      { start: 4, end: 7 },
      { start: 8, end: 11 },
    ]);
    expect(findTextMatches('One ONE one', 'one', true)).toEqual([{ start: 8, end: 11 }]);
  });

  it('returns nothing for an empty query', () => {
    expect(findTextMatches('anything', '', false)).toEqual([]);
  });
});

const ROWS: ConflictSearchRow[] = [
  {
    row: 0,
    rowKey: 't0:0',
    texts: [{ area: 'both', text: 'shared context', rangeKey: 't0:0' }],
  },
  {
    row: 1,
    rowKey: 'c1:0',
    texts: [
      { area: 'current', text: 'keep this value', rangeKey: 'c1:0' },
      { area: 'incoming', text: 'drop this value', rangeKey: 'i1:0' },
    ],
  },
  {
    row: 2,
    rowKey: 'p1:0',
    texts: [{ area: 'result', text: 'keep this value', rangeKey: 'p1:0' }],
  },
];

describe('conflict search', () => {
  it('matches current, incoming and result text', () => {
    const matches = findConflictMatches(ROWS, 'this', false);
    expect(matches.map((m) => m.area)).toEqual(['current', 'incoming', 'result']);
    expect(matches.map((m) => m.rowKey)).toEqual(['c1:0', 'c1:0', 'p1:0']);
  });

  it('matches shared context once and exposes ranges per row', () => {
    const matches = findConflictMatches(ROWS, 'shared', false);
    expect(matches).toHaveLength(1);
    expect(matches[0].area).toBe('both');
    const ranges = buildSearchRanges(matches, 0);
    expect(ranges.get('t0:0')).toEqual([{ start: 0, end: 6, current: true }]);
  });

  it('marks only the selected match as current', () => {
    const matches = findConflictMatches(ROWS, 'value', false);
    const ranges = buildSearchRanges(matches, 1);
    expect(ranges.get('c1:0')).toEqual([{ start: 10, end: 15, current: false }]);
    expect(ranges.get('i1:0')).toEqual([{ start: 10, end: 15, current: true }]);
    expect(ranges.get('p1:0')).toEqual([{ start: 10, end: 15, current: false }]);
  });
});
