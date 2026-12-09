export interface StatsQuery {
  since: number | null;
  until: number | null;
  excludeMerges: boolean;
  authors?: string[] | null;
}

export interface StatsProgress {
  path: string;
  phase: 'scanning' | 'indexing' | 'measuring';
  done: number;
  total: number;
}

export interface IndexOutcome {
  tip: string | null;
  indexed: number;
  totalCommits: number;
  rebuilt: boolean;
  cancelled: boolean;
  upToDate: boolean;
  elapsedMs: number;
}

export interface DayCount {
  day: string;
  count: number;
}

export interface Activity {
  total: number;
  days: DayCount[];
  weekdays: number[];
  hours: number[];
  first: number | null;
  last: number | null;
}

export interface Contributor {
  name: string;
  email: string;
  commits: number;
  additions: number;
  deletions: number;
  first: number;
  last: number;
}

export interface Hotspot {
  path: string;
  commits: number;
  additions: number;
  deletions: number;
  churn: number;
  authors: number;
}

export interface LanguageStat {
  name: string;
  files: number;
  loc: number;
}

export interface Makeup {
  languages: LanguageStat[];
  files: number;
  loc: number;
  sizeBytes: number;
  branches: number;
  tags: number;
}

export interface RepoStats {
  tip: string | null;
  activity: Activity;
  contributors: Contributor[];
  hotspots: Hotspot[];
  singleAuthorFiles: Hotspot[];
  makeup: Makeup;
  biggestCommit?: BiggestCommit | null;
  biggestCommits?: BigCommits;
  topLanguages?: LanguageStat[];
}

export interface BiggestCommit {
  oid: string;
  lines: number;
  ts: number;
}

export interface BigCommit {
  oid: string;
  summary: string;
  author: string;
  email: string;
  lines: number;
  files: number;
  ts: number;
}

export interface BigCommits {
  byLines: BigCommit[];
  byFiles: BigCommit[];
}

export interface RecordAuthor {
  name: string;
  email: string;
  commits: number;
  lines: number;
}

export interface RecordFirstCommit {
  oid: string;
  summary: string;
  author: string;
  email: string;
  ts: number;
}

export interface RecordRelease {
  tag: string;
  previousTag: string | null;
  commits: number;
  lines: number;
  fromTs: number;
  toTs: number;
}

export interface RecordMonth {
  month: string;
  count: number;
}

export interface RecordFile {
  path: string;
  commits: number;
}

export interface NetLines {
  added: number;
  deleted: number;
}

export interface RepoRecords {
  topByCommits: RecordAuthor | null;
  topByLines: RecordAuthor | null;
  contributors: number;
  newcomers: number;
  busFactor: number;
  firstCommit: RecordFirstCommit | null;
  biggestRelease: RecordRelease | null;
  biggestByLines: BigCommit | null;
  biggestByFiles: BigCommit | null;
  repoAgeDays: number | null;
  busiestDay: DayCount | null;
  longestStreak: number;
  longestGapDays: number | null;
  busiestMonth: RecordMonth | null;
  mostTouchedFile: RecordFile | null;
  nightShare: number;
  weekendShare: number;
  netLines: NetLines;
  medianCommitLines: number;
  soloFiles: number;
}

export interface WrappedFile {
  repo: string;
  path: string;
  commits: number;
}

export interface RepoCommitTotal {
  path: string;
  commits: number;
  indexed: boolean;
}

export type MilestoneKind =
  | 'first_commit'
  | 'commit_100'
  | 'commit_1000'
  | 'commit_10000'
  | 'commit_100000'
  | 'biggest_commit'
  | 'longest_gap'
  | 'tag'
  | 'repo_age';

export interface Milestone {
  kind: MilestoneKind;
  label: string;
  ts: number;
  oid: string | null;
  value: number | null;
  detail: string | null;
}

export interface RepoCount {
  repo: string;
  commits: number;
}

export interface UserStats {
  totalCommits: number;
  reposCounted: number;
  missing: string[];
  days: DayCount[];
  hours: number[];
  weekdays: number[];
  longestStreak: number;
  currentStreak: number;
  topRepos: RepoCount[];
  topLanguages: LanguageStat[];
  longestGapSecs: number | null;
  shortestGapSecs: number | null;
  first: number | null;
  last: number | null;
  biggestCommit?: BiggestCommit | null;
  biggestCommits?: BigCommits | null;
  topFiles?: WrappedFile[];
}

export type AgentRunOutcome = 'running' | 'finished' | 'failed' | 'cancelled';

export interface AgentRun {
  id: string;
  agent: string;
  repo: string;
  kind: string;
  startedAt: number;
  endedAt: number | null;
  outcome: AgentRunOutcome;
}

export interface AgentGroup {
  key: string;
  runs: number;
  finished: number;
  failed: number;
  cancelled: number;
  totalSecs: number;
}

export interface AgentDay {
  day: string;
  runs: number;
}

export interface AgentUsage {
  runs: AgentRun[];
  byAgent: AgentGroup[];
  byRepo: AgentGroup[];
  byKind: AgentGroup[];
  byDay: AgentDay[];
}

export interface AgentRunQuery {
  since: number | null;
  until: number | null;
}
