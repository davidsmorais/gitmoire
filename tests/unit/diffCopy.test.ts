import { describe, expect, it } from 'vitest';
import type { DiffLine } from '@darkmagicstudios/core';
import { diffLineNumber, pathLineRef } from '@/features/diff/diffCopy';

const line = (kind: DiffLine['kind'], oldLineNo: number | null, newLineNo: number | null): DiffLine => ({
  kind,
  oldLineNo,
  newLineNo,
  content: 'x',
});

describe('path:line references', () => {
  it('uses the new line number for context and additions', () => {
    expect(pathLineRef('src/a.ts', line('context', 4, 6))).toBe('src/a.ts:6');
    expect(pathLineRef('src/a.ts', line('addition', null, 9))).toBe('src/a.ts:9');
  });

  it('uses the old line number for deletions', () => {
    expect(diffLineNumber(line('deletion', 12, null))).toBe(12);
    expect(pathLineRef('src/a.ts', line('deletion', 12, null))).toBe('src/a.ts:12');
  });

  it('returns null when the line has no number', () => {
    expect(pathLineRef('src/a.ts', line('addition', null, null))).toBeNull();
  });
});
