import { longestActiveStreak } from '@darkmagicstudios/core';
import type {
  AgentGroup,
  AgentRun,
  AgentRunQuery,
  AgentUsage,
  Contributor,
  DayCount,
  Hotspot,
  IndexOutcome,
  Makeup,
  Milestone,
  BigCommit,
  BigCommits,
  RepoRecords,
  RepoStats,
  StatsQuery,
  UserStats,
} from '@darkmagicstudios/core';

const DAY = 86_400;
const DEMO_NOW = 1_767_225_600;
const DEMO_DAYS = 420;

const pseudo = (seed: number): number => {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const dayLabel = (secs: number): string => new Date(secs * 1000).toISOString().slice(0, 10);

const demoDayCounts = (query: StatsQuery): DayCount[] => {
  const days: DayCount[] = [];
  for (let offset = DEMO_DAYS; offset >= 0; offset -= 1) {
    const ts = DEMO_NOW - offset * DAY;
    if (query.since !== null && ts < query.since) continue;
    if (query.until !== null && ts > query.until) continue;
    const weekday = new Date(ts * 1000).getUTCDay();
    const quiet = weekday === 0 || weekday === 6;
    const roll = pseudo(offset + 1);
    const count = roll < (quiet ? 0.75 : 0.25) ? 0 : Math.ceil(pseudo(offset + 99) * (quiet ? 3 : 9));
    if (count > 0) days.push({ day: dayLabel(ts), count });
  }
  return days;
};

const distribute = (days: DayCount[]): { weekdays: number[]; hours: number[] } => {
  const weekdays = new Array<number>(7).fill(0);
  const hours = new Array<number>(24).fill(0);
  days.forEach((entry, index) => {
    weekdays[new Date(`${entry.day}T00:00:00Z`).getUTCDay()] += entry.count;
    for (let n = 0; n < entry.count; n += 1) {
      const hour = Math.min(23, Math.floor(8 + pseudo(index * 31 + n) * 12));
      hours[hour] += 1;
    }
  });
  return { weekdays, hours };
};

const CONTRIBUTORS: Contributor[] = [
  { name: 'Demo Wizard', email: 'wizard@gitmoire.dev', commits: 212, additions: 18_420, deletions: 6_210, first: DEMO_NOW - 400 * DAY, last: DEMO_NOW },
  { name: 'Ada Lovelace', email: 'ada@gitmoire.dev', commits: 118, additions: 9_870, deletions: 3_020, first: DEMO_NOW - 380 * DAY, last: DEMO_NOW - 3 * DAY },
  { name: 'Grace Hopper', email: 'grace@gitmoire.dev', commits: 64, additions: 4_110, deletions: 1_980, first: DEMO_NOW - 300 * DAY, last: DEMO_NOW - 20 * DAY },
  { name: 'Linus T.', email: 'linus@gitmoire.dev', commits: 6, additions: 320, deletions: 41, first: DEMO_NOW - 90 * DAY, last: DEMO_NOW - 60 * DAY },
];

const HOTSPOTS: Hotspot[] = [
  { path: 'src/core/ipc.ts', commits: 84, additions: 2_100, deletions: 900, churn: 3_000, authors: 3 },
  { path: 'src/features/graph/CommitGraph.tsx', commits: 61, additions: 1_700, deletions: 1_100, churn: 2_800, authors: 2 },
  { path: 'src-tauri/src/core/history.rs', commits: 47, additions: 1_300, deletions: 700, churn: 2_000, authors: 2 },
  { path: 'src/features/settings/store.ts', commits: 39, additions: 1_500, deletions: 400, churn: 1_900, authors: 4 },
  { path: 'src-tauri/src/core/stats.rs', commits: 12, additions: 1_100, deletions: 120, churn: 1_220, authors: 1 },
];

const MAKEUP: Makeup = {
  languages: [
    { name: 'TypeScript', files: 310, loc: 48_200 },
    { name: 'Rust', files: 64, loc: 21_900 },
    { name: 'CSS', files: 12, loc: 3_400 },
    { name: 'Markdown', files: 28, loc: 2_900 },
    { name: 'JSON', files: 18, loc: 1_100 },
  ],
  files: 432,
  loc: 77_500,
  sizeBytes: 9_800_000,
  branches: 7,
  tags: 23,
};

export const demoIndex = (): IndexOutcome => ({
  tip: 'd'.repeat(40),
  indexed: 0,
  totalCommits: 400,
  rebuilt: false,
  cancelled: false,
  upToDate: true,
  elapsedMs: 0,
});

const DEMO_BIG: BigCommit[] = [
  { oid: 'e'.repeat(40), summary: 'Import the first graph renderer', author: 'Ada Vale', email: 'ada@example.dev', lines: 8_420, files: 64, ts: DEMO_NOW - 200 * DAY },
  { oid: '1'.repeat(40), summary: 'Rework the diff pipeline', author: 'Moss Reed', email: 'moss@example.dev', lines: 3_180, files: 112, ts: DEMO_NOW - 90 * DAY },
  { oid: '2'.repeat(40), summary: 'Port settings to the new store', author: 'Ada Vale', email: 'ada@example.dev', lines: 1_940, files: 38, ts: DEMO_NOW - 41 * DAY },
];

const demoBigCommits = (): BigCommits => ({
  byLines: DEMO_BIG,
  byFiles: [...DEMO_BIG].sort((a, b) => b.files - a.files),
});

export const demoRepoRecords = (query: StatsQuery): RepoRecords => {
  const days = demoDayCounts(query);
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const busiest = days.reduce<DayCount | null>((best, d) => (best === null || d.count > best.count ? d : best), null);
  const first = days.length > 0 ? Date.parse(`${days[0].day}T00:00:00Z`) / 1000 : DEMO_NOW - 400 * DAY;
  return {
    topByCommits: total > 0 ? { name: 'Ada Vale', email: 'ada@example.dev', commits: Math.round(total * 0.48), lines: 41_200 } : null,
    topByLines: total > 0 ? { name: 'Moss Reed', email: 'moss@example.dev', commits: Math.round(total * 0.31), lines: 58_900 } : null,
    contributors: total > 0 ? 6 : 0,
    newcomers: total > 0 ? 2 : 0,
    busFactor: total > 0 ? 2 : 0,
    firstCommit: total > 0 ? { oid: 'a'.repeat(40), summary: 'Initial commit', author: 'Ada Vale', email: 'ada@example.dev', ts: first } : null,
    biggestRelease: total > 0 ? { tag: 'v0.9.0', previousTag: 'v0.8.0', commits: 61, lines: 12_480, fromTs: DEMO_NOW - 120 * DAY, toTs: DEMO_NOW - 84 * DAY } : null,
    biggestByLines: total > 0 ? DEMO_BIG[0] : null,
    biggestByFiles: total > 0 ? demoBigCommits().byFiles[0] : null,
    repoAgeDays: 400,
    busiestDay: busiest,
    longestStreak: total > 0 ? longestActiveStreak(days) : 0,
    longestGapDays: total > 0 ? 19 : null,
    busiestMonth: total > 0 ? { month: '2025-09', count: Math.round(total * 0.14) } : null,
    mostTouchedFile: total > 0 ? { path: 'src/features/graph/CommitGraph.tsx', commits: 87 } : null,
    nightShare: total > 0 ? 0.18 : 0,
    weekendShare: total > 0 ? 0.12 : 0,
    netLines: { added: total * 74, deleted: total * 41 },
    medianCommitLines: total > 0 ? 23 : 0,
    soloFiles: total > 0 ? 142 : 0,
  };
};

export const demoRepoStats = (query: StatsQuery): RepoStats => {
  const days = demoDayCounts(query);
  const { weekdays, hours } = distribute(days);
  const total = days.reduce((sum, d) => sum + d.count, 0);
  return {
    tip: 'd'.repeat(40),
    activity: {
      total,
      days,
      weekdays,
      hours,
      first: days.length > 0 ? Date.parse(`${days[0].day}T00:00:00Z`) / 1000 : null,
      last: days.length > 0 ? Date.parse(`${days[days.length - 1].day}T00:00:00Z`) / 1000 : null,
    },
    contributors: CONTRIBUTORS,
    hotspots: HOTSPOTS,
    singleAuthorFiles: HOTSPOTS.filter((h) => h.authors === 1),
    makeup: MAKEUP,
    biggestCommits: total > 0 ? demoBigCommits() : { byLines: [], byFiles: [] },
    biggestCommit: total > 0 ? { oid: 'e'.repeat(40), lines: 8420, ts: Date.parse(`${days[0].day}T00:00:00Z`) / 1000 } : null,
    topLanguages: total > 0 ? MAKEUP.languages : [],
  };
};

export const demoHistory = (): Milestone[] => [
  { kind: 'first_commit', label: 'First commit', ts: DEMO_NOW - 400 * DAY, oid: 'a'.repeat(40), value: 1, detail: null },
  { kind: 'tag', label: 'v0.1.0', ts: DEMO_NOW - 340 * DAY, oid: 'b'.repeat(40), value: null, detail: null },
  { kind: 'commit_100', label: 'Commit number 100', ts: DEMO_NOW - 300 * DAY, oid: 'c'.repeat(40), value: 100, detail: null },
  { kind: 'longest_gap', label: 'Longest quiet gap', ts: DEMO_NOW - 250 * DAY, oid: null, value: 19 * DAY, detail: null },
  { kind: 'biggest_commit', label: 'Biggest commit', ts: DEMO_NOW - 200 * DAY, oid: 'e'.repeat(40), value: 8_420, detail: 'Import the first graph renderer' },
  { kind: 'tag', label: 'v0.14.0', ts: DEMO_NOW - 12 * DAY, oid: 'f'.repeat(40), value: null, detail: null },
  { kind: 'repo_age', label: 'Repository age', ts: DEMO_NOW, oid: 'd'.repeat(40), value: 400, detail: null },
];

export const demoUserStats = (query: StatsQuery): UserStats => {
  const days = demoDayCounts(query);
  const { weekdays, hours } = distribute(days);
  return {
    totalCommits: days.reduce((sum, d) => sum + d.count, 0),
    reposCounted: 3,
    missing: [],
    days,
    hours,
    weekdays,
    longestStreak: longestActiveStreak(days),
    currentStreak: 3,
    topRepos: [
      { repo: '/demo/gitmoire', commits: 212 },
      { repo: '/demo/website', commits: 64 },
      { repo: '/demo/dotfiles', commits: 18 },
    ],
    topLanguages: MAKEUP.languages.slice(0, 4),
    longestGapSecs: 19 * DAY,
    shortestGapSecs: 4,
    first: DEMO_NOW - 400 * DAY,
    last: DEMO_NOW,
    biggestCommit: days.length > 0 ? { oid: 'e'.repeat(40), lines: 420, ts: Date.parse(`${days[0].day}T00:00:00Z`) / 1000 } : null,
    topFiles: days.length > 0 ? HOTSPOTS.slice(0, 5).map((file) => ({ repo: '/demo/gitmoire', path: file.path, commits: file.commits })) : [],
  };
};

const DEMO_RUNS: AgentRun[] = [
  { id: 'r1', agent: 'claude', repo: '/demo/gitmoire', kind: 'review', startedAt: DEMO_NOW - 2 * DAY, endedAt: DEMO_NOW - 2 * DAY + 190, outcome: 'finished' },
  { id: 'r2', agent: 'codex', repo: '/demo/gitmoire', kind: 'review', startedAt: DEMO_NOW - 2 * DAY, endedAt: DEMO_NOW - 2 * DAY + 95, outcome: 'failed' },
  { id: 'r3', agent: 'claude', repo: '/demo/website', kind: 'worker', startedAt: DEMO_NOW - DAY, endedAt: DEMO_NOW - DAY + 640, outcome: 'finished' },
  { id: 'r4', agent: 'gemini', repo: '/demo/website', kind: 'review', startedAt: DEMO_NOW - DAY, endedAt: DEMO_NOW - DAY + 20, outcome: 'cancelled' },
];

const groupRuns = (runs: AgentRun[], key: (run: AgentRun) => string): AgentGroup[] => {
  const groups = new Map<string, AgentGroup>();
  for (const run of runs) {
    const name = key(run);
    const group = groups.get(name) ?? { key: name, runs: 0, finished: 0, failed: 0, cancelled: 0, totalSecs: 0 };
    group.runs += 1;
    if (run.outcome === 'finished') group.finished += 1;
    if (run.outcome === 'failed') group.failed += 1;
    if (run.outcome === 'cancelled') group.cancelled += 1;
    if (run.endedAt !== null) group.totalSecs += Math.max(0, run.endedAt - run.startedAt);
    groups.set(name, group);
  }
  return [...groups.values()].sort((a, b) => b.runs - a.runs || a.key.localeCompare(b.key));
};

export const demoAgentUsage = (query: AgentRunQuery): AgentUsage => {
  const runs = DEMO_RUNS.filter(
    (run) => (query.since === null || run.startedAt >= query.since) && (query.until === null || run.startedAt <= query.until),
  );
  const days = new Map<string, number>();
  for (const run of runs) {
    const label = dayLabel(run.startedAt);
    days.set(label, (days.get(label) ?? 0) + 1);
  }
  return {
    runs,
    byAgent: groupRuns(runs, (run) => run.agent),
    byRepo: groupRuns(runs, (run) => run.repo),
    byKind: groupRuns(runs, (run) => run.kind),
    byDay: [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, count]) => ({ day, runs: count })),
  };
};
