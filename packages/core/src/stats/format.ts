import type { AgentUsage, DayCount, Milestone, RepoStats, UserStats } from './types';

export const longestActiveStreak = (days: DayCount[]): number => {
  const stamps = [...new Set(days.filter((day) => day.count > 0).map((day) => Date.parse(`${day.day}T00:00:00Z`)))].sort((a, b) => a - b);
  let longest = 0;
  let current = 0;
  let previous = -Infinity;
  for (const stamp of stamps) {
    current = stamp - previous === 86_400_000 ? current + 1 : 1;
    longest = Math.max(longest, current);
    previous = stamp;
  }
  return longest;
};

export type StatsRangePreset = 'all' | 'ytd' | '30d' | '90d' | '1y';

export const STATS_RANGE_PRESETS: { id: StatsRangePreset; label: string }[] = [
  { id: 'all', label: 'All time' },
  { id: 'ytd', label: 'Year to date' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: '1y', label: 'Last year' },
];

const RANGE_DAYS: Record<Exclude<StatsRangePreset, 'all' | 'ytd'>, number> = {
  '30d': 30,
  '90d': 90,
  '1y': 365,
};

export const rangeSince = (preset: StatsRangePreset, nowSecs: number): number | null =>
  preset === 'all'
    ? null
    : preset === 'ytd'
      ? Date.UTC(new Date(nowSecs * 1000).getUTCFullYear(), 0, 1) / 1000
      : nowSecs - RANGE_DAYS[preset] * 86_400;

const csvCell = (value: string | number | null): string => {
  const text = value === null ? '' : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const toCsv = (header: string[], rows: (string | number | null)[][]): string =>
  [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');

export const repoStatsCsv = (stats: RepoStats): string => {
  const contributors = toCsv(
    ['name', 'email', 'commits', 'additions', 'deletions', 'first', 'last'],
    stats.contributors.map((c) => [c.name, c.email, c.commits, c.additions, c.deletions, c.first, c.last]),
  );
  const hotspots = toCsv(
    ['path', 'commits', 'additions', 'deletions', 'churn', 'authors'],
    stats.hotspots.map((h) => [h.path, h.commits, h.additions, h.deletions, h.churn, h.authors]),
  );
  const days = toCsv(
    ['day', 'commits'],
    stats.activity.days.map((d) => [d.day, d.count]),
  );
  return [`# contributors\n${contributors}`, `# hotspots\n${hotspots}`, `# activity\n${days}`].join('\n\n');
};

export const userStatsCsv = (stats: UserStats): string => {
  const days = toCsv(
    ['day', 'commits'],
    stats.days.map((d) => [d.day, d.count]),
  );
  const repos = toCsv(
    ['repo', 'commits'],
    stats.topRepos.map((r) => [r.repo, r.commits]),
  );
  const languages = toCsv(
    ['language', 'files', 'changedLines'],
    stats.topLanguages.map((l) => [l.name, l.files, l.loc]),
  );
  return [`# activity\n${days}`, `# repos\n${repos}`, `# languages\n${languages}`].join('\n\n');
};

export const agentUsageCsv = (usage: AgentUsage): string =>
  toCsv(
    ['id', 'agent', 'repo', 'kind', 'startedAt', 'endedAt', 'outcome'],
    usage.runs.map((r) => [r.id, r.agent, r.repo, r.kind, r.startedAt, r.endedAt, r.outcome]),
  );

export const historyCsv = (milestones: Milestone[]): string =>
  toCsv(
    ['kind', 'label', 'ts', 'oid', 'value', 'detail'],
    milestones.map((m) => [m.kind, m.label, m.ts, m.oid, m.value, m.detail]),
  );

export const formatDuration = (secs: number | null): string => {
  if (secs === null) return '—';
  if (secs < 60) return `${secs}s`;
  if (secs < 3_600) return `${Math.round(secs / 60)}m`;
  if (secs < 86_400) return `${Math.round(secs / 3_600)}h`;
  return `${Math.round(secs / 86_400)}d`;
};

export const formatBytes = (bytes: number): string => {
  if (bytes < 1_024) return `${bytes} B`;
  if (bytes < 1_048_576) return `${(bytes / 1_024).toFixed(1)} KB`;
  if (bytes < 1_073_741_824) return `${(bytes / 1_048_576).toFixed(1)} MB`;
  return `${(bytes / 1_073_741_824).toFixed(1)} GB`;
};

export const formatCompact = (value: number): string =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(1)}M`
    : value >= 10_000
      ? `${Math.round(value / 1_000)}k`
      : value >= 1_000
        ? `${(value / 1_000).toFixed(1)}k`
        : String(value);

export const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const heatmapLevel = (count: number, max: number): 0 | 1 | 2 | 3 | 4 => {
  if (count <= 0 || max <= 0) return 0;
  const ratio = count / max;
  if (ratio > 0.75) return 4;
  if (ratio > 0.5) return 3;
  if (ratio > 0.25) return 2;
  return 1;
};

export interface HeatmapCell {
  day: string;
  count: number;
  column: number;
  row: number;
}

const dayToEpochDays = (day: string): number => {
  const [year, month, date] = day.split('-').map(Number);
  return Math.floor(Date.UTC(year, month - 1, date) / 86_400_000);
};

const epochDaysToDay = (days: number): string => new Date(days * 86_400_000).toISOString().slice(0, 10);

export const buildHeatmap = (
  days: { day: string; count: number }[],
  weeks = 53,
): { cells: HeatmapCell[]; max: number } => {
  if (days.length === 0) return { cells: [], max: 0 };
  const counts = new Map(days.map((d) => [d.day, d.count]));
  const last = dayToEpochDays(days[days.length - 1].day);
  const lastWeekday = (last + 4) % 7;
  const start = last - lastWeekday - (weeks - 1) * 7;
  const cells: HeatmapCell[] = [];
  let max = 0;
  for (let offset = 0; offset < weeks * 7; offset += 1) {
    const day = epochDaysToDay(start + offset);
    const count = counts.get(day) ?? 0;
    max = Math.max(max, count);
    cells.push({ day, count, column: Math.floor(offset / 7), row: offset % 7 });
  }
  return { cells, max };
};
