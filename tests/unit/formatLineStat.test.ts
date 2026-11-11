import { describe, expect, it } from 'vitest';
import { formatCount, hasLineStat } from '@/features/agents/formatLineStat';

describe('formatCount', () => {
  it('leaves small numbers alone', () => {
    expect(formatCount(0)).toBe('0');
    expect(formatCount(999)).toBe('999');
  });
  it('abbreviates thousands', () => {
    expect(formatCount(1000)).toBe('1k');
    expect(formatCount(1234)).toBe('1.2k');
    expect(formatCount(12_500)).toBe('13k');
  });
  it('abbreviates millions', () => {
    expect(formatCount(1_250_000)).toBe('1.2M');
  });
  it('clamps negatives', () => {
    expect(formatCount(-5)).toBe('0');
  });
});

describe('hasLineStat', () => {
  it('is false only when both are zero', () => {
    expect(hasLineStat(0, 0)).toBe(false);
    expect(hasLineStat(1, 0)).toBe(true);
    expect(hasLineStat(0, 2)).toBe(true);
  });
});
