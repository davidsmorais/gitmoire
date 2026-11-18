import {
  agentUsageCsv,
  formatCompact,
  formatDuration,
  historyCsv,
  repoStatsCsv,
  userStatsCsv,
  WEEKDAY_LABELS,
  type AgentUsage,
  type Milestone,
  type RepoStats,
  type UserStats,
} from '@darkmagicstudios/core';
import { downloadBlob, downloadText, renderStatsCard, safeFileName, type StatsCard } from './exportFiles';
import { repoLabel } from './dates';

export interface ExportTarget {
  fileBase: string;
  json: () => unknown;
  csv: () => string;
  card: () => StatsCard;
}

const weekdayBars = (values: number[]) => WEEKDAY_LABELS.map((label, index) => ({ label, value: values[index] ?? 0 }));

export const repoExportTarget = (path: string, stats: RepoStats, history: Milestone[]): ExportTarget => ({
  fileBase: `${safeFileName(repoLabel(path))}-stats`,
  json: () => ({ repo: path, stats, history }),
  csv: () => `${repoStatsCsv(stats)}\n\n# history\n${historyCsv(history)}`,
  card: () => ({
    title: repoLabel(path),
    subtitle: 'Repository stats',
    tiles: [
      { label: 'Commits', value: formatCompact(stats.activity.total) },
      { label: 'Contributors', value: String(stats.contributors.length) },
      { label: 'Lines of code', value: formatCompact(stats.makeup.loc) },
      { label: 'Files', value: formatCompact(stats.makeup.files) },
    ],
    bars: weekdayBars(stats.activity.weekdays),
  }),
});

export const userExportTarget = (stats: UserStats): ExportTarget => ({
  fileBase: 'my-stats',
  json: () => stats,
  csv: () => userStatsCsv(stats),
  card: () => ({
    title: 'My commits',
    subtitle: `Across ${stats.reposCounted} repositories`,
    tiles: [
      { label: 'Commits', value: formatCompact(stats.totalCommits) },
      { label: 'Longest streak', value: `${stats.longestStreak} days` },
      { label: 'Current streak', value: `${stats.currentStreak} days` },
      { label: 'Shortest gap', value: formatDuration(stats.shortestGapSecs) },
    ],
    bars: weekdayBars(stats.weekdays),
  }),
});

export const agentExportTarget = (usage: AgentUsage): ExportTarget => ({
  fileBase: 'agent-usage',
  json: () => usage,
  csv: () => agentUsageCsv(usage),
  card: () => ({
    title: 'Agent usage',
    subtitle: 'Runs launched from gitmoire',
    tiles: [
      { label: 'Runs', value: String(usage.runs.length) },
      { label: 'Finished', value: String(usage.runs.filter((r) => r.outcome === 'finished').length) },
      { label: 'Failed', value: String(usage.runs.filter((r) => r.outcome === 'failed').length) },
      { label: 'Agents', value: String(usage.byAgent.length) },
    ],
    bars: usage.byDay.slice(-14).map((entry) => ({ label: entry.day.slice(5), value: entry.runs })),
  }),
});

export const exportJson = (target: ExportTarget): void =>
  downloadText(JSON.stringify(target.json(), null, 2), `${target.fileBase}.json`, 'application/json');

export const exportCsv = (target: ExportTarget): void =>
  downloadText(target.csv(), `${target.fileBase}.csv`, 'text/csv');

export const exportPng = async (target: ExportTarget): Promise<void> =>
  downloadBlob(await renderStatsCard(target.card()), `${target.fileBase}.png`);
