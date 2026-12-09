import { describe, expect, it } from 'vitest';
import {
  agentUsageCsv,
  buildHeatmap,
  formatBytes,
  formatCompact,
  formatDuration,
  heatmapLevel,
  rangeSince,
  repoStatsCsv,
  toCsv,
  type RepoStats,
} from '@darkmagicstudios/core';

describe('stats formatting', () => {
  it('escapes csv cells with commas, quotes and newlines', () => {
    expect(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['line\nbreak', null]])).toBe(
      'a,b\n"x,y","say ""hi"""\n"line\nbreak",',
    );
  });

  it('turns presets into since timestamps', () => {
    expect(rangeSince('all', 1_000_000)).toBeNull();
    expect(rangeSince('ytd', Date.UTC(2026, 5, 15) / 1000)).toBe(Date.UTC(2026, 0, 1) / 1000);
    expect(rangeSince('30d', 10_000_000)).toBe(10_000_000 - 30 * 86_400);
  });

  it('formats durations, bytes and compact counts', () => {
    expect(formatDuration(null)).toBe('—');
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(7_200)).toBe('2h');
    expect(formatBytes(2_048)).toBe('2.0 KB');
    expect(formatCompact(1_500)).toBe('1.5k');
    expect(formatCompact(42_000)).toBe('42k');
  });

  it('buckets heatmap levels', () => {
    expect(heatmapLevel(0, 10)).toBe(0);
    expect(heatmapLevel(1, 10)).toBe(1);
    expect(heatmapLevel(10, 10)).toBe(4);
  });

  it('builds a week-aligned heatmap ending on the last active day', () => {
    const { cells, max } = buildHeatmap(
      [
        { day: '2024-01-01', count: 2 },
        { day: '2024-01-03', count: 5 },
      ],
      4,
    );
    expect(cells).toHaveLength(28);
    expect(max).toBe(5);
    const wednesday = cells.find((c) => c.day === '2024-01-03');
    expect(wednesday?.row).toBe(3);
    expect(cells[0].row).toBe(0);
  });

  it('returns an empty heatmap with no activity', () => {
    expect(buildHeatmap([])).toEqual({ cells: [], max: 0 });
  });

  it('exports repo stats and agent runs as csv sections', () => {
    const stats = {
      tip: null,
      activity: { total: 1, days: [{ day: '2024-01-01', count: 1 }], weekdays: [], hours: [], first: 1, last: 1 },
      contributors: [{ name: 'A, B', email: 'a@x.dev', commits: 1, additions: 2, deletions: 3, first: 1, last: 1 }],
      hotspots: [{ path: 'a.rs', commits: 1, additions: 2, deletions: 3, churn: 5, authors: 1 }],
      singleAuthorFiles: [],
      makeup: { languages: [], files: 0, loc: 0, sizeBytes: 0, branches: 0, tags: 0 },
    } satisfies RepoStats;
    const csv = repoStatsCsv(stats);
    expect(csv).toContain('# contributors');
    expect(csv).toContain('"A, B"');
    expect(csv).toContain('a.rs,1,2,3,5,1');
    expect(
      agentUsageCsv({
        runs: [{ id: '1', agent: 'claude', repo: '/r', kind: 'review', startedAt: 1, endedAt: null, outcome: 'running' }],
        byAgent: [],
        byRepo: [],
        byKind: [],
        byDay: [],
      }),
    ).toBe('id,agent,repo,kind,startedAt,endedAt,outcome\n1,claude,/r,review,1,,running');
  });
});
