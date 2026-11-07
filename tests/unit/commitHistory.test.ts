import { describe, expect, it } from 'vitest';
import { MESSAGE_HISTORY_LIMIT, pushMessageHistory } from '@/features/commit/draftStore';

describe('pushMessageHistory', () => {
  it('puts the newest first and de-duplicates', () => {
    expect(pushMessageHistory(['b', 'a'], 'a')).toEqual(['a', 'b']);
  });

  it('ignores blank messages', () => {
    expect(pushMessageHistory(['a'], '  \n ')).toEqual(['a']);
  });

  it('caps the list', () => {
    const full = Array.from({ length: MESSAGE_HISTORY_LIMIT }, (_, i) => `m${i}`);
    const next = pushMessageHistory(full, 'fresh');
    expect(next).toHaveLength(MESSAGE_HISTORY_LIMIT);
    expect(next[0]).toBe('fresh');
  });
});
