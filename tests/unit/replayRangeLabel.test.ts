import { describe, expect, it } from 'vitest';
import { replayRangeLabel, replayStartOfYear } from '@/features/replay/rangeLabel';

const now = Date.UTC(2026, 11, 10) / 1000;
const since = Date.UTC(2026, 0, 1) / 1000;
const until = Date.UTC(2026, 11, 10, 23, 59, 59) / 1000;

describe('replayRangeLabel', () => {
  it('labels all history', () => {
    expect(replayRangeLabel('all', {}, now)).toBe('All time');
  });

  it('spells out the year-to-date dates', () => {
    expect(replayStartOfYear(now)).toBe(since);
    expect(replayRangeLabel('ytd', { since }, now)).toBe('1 Jan 2026 – 10 Dec 2026');
  });

  it('spells out an explicit date range', () => {
    expect(replayRangeLabel('dates', { since, until }, now)).toBe('1 Jan 2026 – 10 Dec 2026');
    expect(replayRangeLabel('dates', { since }, now)).toBe('From 1 Jan 2026');
    expect(replayRangeLabel('dates', { until }, now)).toBe('Until 10 Dec 2026');
  });

  it('describes commit ranges without inventing dates', () => {
    expect(replayRangeLabel('commits', { from: 'v1.0.0' }, now)).toBe('v1.0.0 → HEAD');
    expect(replayRangeLabel('commits', {}, now)).toBe('All time');
  });
});
