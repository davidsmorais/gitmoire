import { describe, expect, it } from 'vitest';
import { filtersActive, parseFilterTimestamp } from '@/features/graph/GraphFindFilters';

describe('graph find filter helpers', () => {
  it('parses ISO date boundaries to unix seconds', () => {
    const since = parseFilterTimestamp('2024-06-01', false);
    const until = parseFilterTimestamp('2024-06-01', true);
    expect(since).toBeTypeOf('number');
    expect(until).toBeTypeOf('number');
    expect(until).toBeGreaterThan(since!);
  });

  it('detects when advanced filters are active', () => {
    expect(
      filtersActive({ path: '', content: '', contentRegex: false, since: '', until: '' }),
    ).toBe(false);
    expect(
      filtersActive({ path: 'src/', content: '', contentRegex: false, since: '', until: '' }),
    ).toBe(true);
    expect(
      filtersActive({ path: '', content: '', contentRegex: true, since: '', until: '' }),
    ).toBe(false);
  });
});
