import type { ReplayQuery } from '@darkmagicstudios/core';

export type ReplayRangeMode = 'all' | 'ytd' | 'dates' | 'commits';

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const day = (secs: number) => DAY.format(new Date(secs * 1000));

export const replayStartOfYear = (now = Date.now() / 1000): number =>
  Math.floor(Date.UTC(new Date(now * 1000).getUTCFullYear(), 0, 1) / 1000);

export const replayRangeLabel = (mode: ReplayRangeMode, query: ReplayQuery, now = Date.now() / 1000): string => {
  if (mode === 'all') return 'All time';
  if (mode === 'ytd') return `${day(query.since ?? replayStartOfYear(now))} – ${day(now)}`;
  if (mode === 'dates') {
    if (query.since !== undefined && query.until !== undefined) return `${day(query.since)} – ${day(query.until)}`;
    if (query.since !== undefined) return `From ${day(query.since)}`;
    if (query.until !== undefined) return `Until ${day(query.until)}`;
    return 'All time';
  }
  if (query.from || query.to) return `${query.from ?? 'start'} → ${query.to ?? 'HEAD'}`;
  return 'All time';
};
