import { describe, expect, it } from 'vitest';
import type { FileDiff } from '@darkmagicstudios/core';
import {
  boundedMatchIndex,
  findLineTextMatches,
  findMatchCounter,
  nextMatchIndex,
  prevMatchIndex,
} from '@/shared/inFileFind';
import { lineHighlightRanges } from '@/shared/searchHighlight';

function diffFor(path: string, lines: string[]): FileDiff {
  return {
    path,
    oldPath: null,
    status: 'modified',
    isBinary: false,
    isImage: false,
    oldImage: null,
    newImage: null,
    additions: lines.length,
    deletions: 0,
    hunks: [
      {
        oldStart: 1,
        oldLines: lines.length,
        newStart: 1,
        newLines: lines.length,
        header: '@@',
        lines: lines.map((content, index) => ({
          kind: 'addition' as const,
          content,
          oldLineNo: null,
          newLineNo: index + 1,
        })),
      },
    ],
  };
}

function collectDiffMatches(diff: FileDiff, query: string): number {
  let count = 0;
  for (const hunk of diff.hunks) {
    for (const line of hunk.lines) {
      const hay = line.content.toLowerCase();
      const needle = query.toLowerCase();
      let index = hay.indexOf(needle);
      while (index !== -1) {
        count += 1;
        index = hay.indexOf(needle, index + Math.max(needle.length, 1));
      }
    }
  }
  return count;
}

describe('in-file find helpers', () => {
  it('finds matches line-by-line for editor content', () => {
    const lines = ['hello world', 'say hello again'];
    expect(findLineTextMatches(lines, 'hello', false)).toEqual([
      { lineIndex: 0, start: 0, end: 5 },
      { lineIndex: 1, start: 4, end: 9 },
    ]);
  });

  it('scopes working-change diff search to one file payload at a time', () => {
    const a = diffFor('a.ts', ['alpha beta']);
    const b = diffFor('b.ts', ['alpha beta']);
    expect(collectDiffMatches(a, 'alpha')).toBe(1);
    expect(collectDiffMatches(b, 'alpha')).toBe(1);
    expect(a.path).not.toBe(b.path);
  });

  it('formats match counters', () => {
    expect(findMatchCounter('x', 2, 5)).toBe('3 / 5');
    expect(findMatchCounter('x', 0, 0)).toBe('0 / 0');
    expect(findMatchCounter('', 0, 0)).toBe('');
  });

  it('wraps next and previous match indices', () => {
    expect(nextMatchIndex(2, 3)).toBe(0);
    expect(prevMatchIndex(0, 3)).toBe(2);
    expect(boundedMatchIndex(5, 3)).toBe(2);
  });

  it('marks only the active line range as current', () => {
    const matches = findLineTextMatches(['one two one'], 'one', true);
    const ranges = lineHighlightRanges(matches, 1);
    expect(ranges.get(0)).toEqual([
      { start: 0, end: 3, current: false },
      { start: 8, end: 11, current: true },
    ]);
  });
});