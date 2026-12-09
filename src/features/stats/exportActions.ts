import {
  agentUsageCsv,
  formatCompact,
  formatDuration,
  historyCsv,
  repoStatsCsv,
  userStatsCsv,
  type AgentUsage,
  type Milestone,
  type RepoStats,
  type UserStats,
} from '@darkmagicstudios/core';
import { ipc, isTauri, saveFileDialog } from '@/core/ipc';
import {
  blobToBase64,
  downloadBlob,
  downloadText,
  renderStatsCard,
  safeFileName,
  STATS_CARD_LIMIT,
  type StatsCard,
} from './exportFiles';
import { repoLabel } from './dates';
import type { ShareTheme } from './shareTheme';

export interface ExportTarget {
  fileBase: string;
  json: () => unknown;
  csv: () => string;
  card: () => StatsCard;
}

export const repoExportTarget = (path: string, stats: RepoStats, history: Milestone[]): ExportTarget => ({
  fileBase: `${safeFileName(repoLabel(path))}-stats`,
  json: () => ({ repo: path, stats, history }),
  csv: () => `${repoStatsCsv(stats)}\n\n# history\n${historyCsv(history)}`,
  card: () => {
    const additions = stats.contributors.reduce((sum, c) => sum + c.additions, 0);
    const deletions = stats.contributors.reduce((sum, c) => sum + c.deletions, 0);
    return {
      title: repoLabel(path),
      subtitle: 'Repository stats',
      rangeLabel: '',
      tiles: [
        { label: 'Commits', value: formatCompact(stats.activity.total) },
        { label: 'Contributors', value: String(stats.contributors.length) },
        { label: 'Lines added', value: `+${formatCompact(additions)}` },
        { label: 'Lines removed', value: `−${formatCompact(deletions)}` },
      ],
      section: {
        title: 'Top contributors',
        rows: stats.contributors
          .slice(0, STATS_CARD_LIMIT)
          .map((contributor) => ({ label: contributor.name, value: contributor.commits, text: `${formatCompact(contributor.commits)}` })),
      },
    };
  },
});

export const userExportTarget = (stats: UserStats): ExportTarget => ({
  fileBase: 'my-stats',
  json: () => stats,
  csv: () => userStatsCsv(stats),
  card: () => ({
    title: 'My commits',
    subtitle: `Across ${stats.reposCounted} repositories`,
    rangeLabel: '',
    tiles: [
      { label: 'Commits', value: formatCompact(stats.totalCommits) },
      { label: 'Longest streak', value: `${stats.longestStreak} days` },
      { label: 'Current streak', value: `${stats.currentStreak} days` },
      { label: 'Time between commits', value: formatDuration(stats.shortestGapSecs) },
    ],
    section: {
      title: 'Top repositories',
      rows: stats.topRepos
        .slice(0, STATS_CARD_LIMIT)
        .map((repo) => ({ label: repoLabel(repo.repo), value: repo.commits, text: `${formatCompact(repo.commits)}` })),
    },
  }),
});

export const agentExportTarget = (usage: AgentUsage): ExportTarget => ({
  fileBase: 'agent-usage',
  json: () => usage,
  csv: () => agentUsageCsv(usage),
  card: () => ({
    title: 'Agent usage',
    subtitle: 'Runs launched from gitmoire',
    rangeLabel: '',
    tiles: [
      { label: 'Runs', value: String(usage.runs.length) },
      { label: 'Finished', value: String(usage.runs.filter((r) => r.outcome === 'finished').length) },
      { label: 'Failed', value: String(usage.runs.filter((r) => r.outcome === 'failed').length) },
      { label: 'Agents', value: String(usage.byAgent.length) },
    ],
    section: {
      title: 'Runs per agent',
      rows: usage.byAgent
        .slice(0, STATS_CARD_LIMIT)
        .map((group) => ({ label: group.key, value: group.runs, text: `${group.runs} runs` })),
    },
  }),
});

export const exportJson = (target: ExportTarget): void =>
  downloadText(JSON.stringify(target.json(), null, 2), `${target.fileBase}.json`, 'application/json');

export const exportCsv = (target: ExportTarget): void =>
  downloadText(target.csv(), `${target.fileBase}.csv`, 'text/csv');

export interface ShareCardOptions {
  layout: 'landscape' | 'square' | 'portrait';
  rangeLabel: string;
  logoUrl?: string | null;
  theme?: ShareTheme;
}

export const exportPng = async (target: ExportTarget, options: ShareCardOptions): Promise<boolean> => {
  const card = target.card();
  card.rangeLabel = options.rangeLabel;
  card.logoUrl = options.logoUrl ?? null;
  card.theme = options.theme;
  return exportCardPng(card, target.fileBase, options.layout);
};

export const exportCardPng = async (card: StatsCard, fileBase: string, layout: ShareCardOptions['layout']): Promise<boolean> => {
  const blob = await renderStatsCard(card, layout);
  const fileName = `${safeFileName(fileBase)}.png`;
  if (isTauri()) {
    const chosen = await saveFileDialog(fileName, 'PNG image', ['png']);
    if (!chosen) return false;
    await ipc.writeFileBytes(chosen, await blobToBase64(blob));
  } else {
    downloadBlob(blob, fileName);
  }
  return true;
};
