import { formatCompact, longestActiveStreak as longestStreak, type AgentUsage, type BigCommit, type DayCount, type RepoRecords, type RepoStats, type UserStats } from '@darkmagicstudios/core';
import { repoLabel } from './dates';
import type { StatsCard, StatsCardIdentity, StatsCardRow, StatsCardTile } from './exportFiles';

export interface WrappedPrivacy {
  hideRepos: boolean;
  hideFiles: boolean;
  hideEmails: boolean;
  hideIdentity?: boolean;
}

export const PRIVATE_WRAPPED: WrappedPrivacy = { hideRepos: true, hideFiles: true, hideEmails: true, hideIdentity: true };

export { longestStreak };

export interface WrappedInput {
  repoPath: string | null;
  repo: RepoStats | null;
  user: UserStats | null;
  agents: AgentUsage;
  rangeLabel: string;
  privacy: WrappedPrivacy;
  logoUrl?: string | null;
  logos?: Record<string, string>;
  records?: RepoRecords | null;
  identity?: StatsCardIdentity | null;
  avatars?: Record<string, CanvasImageSource>;
}

const percent = (share: number): string => `${Math.round(share * 100)}%`;

export const buildWrappedCards = ({ repoPath, repo, user, agents, rangeLabel, privacy, logoUrl, logos = {}, records = null, identity = null, avatars = {} }: WrappedInput): StatsCard[] => {
  const total = repo?.activity.total ?? user?.totalCommits ?? 0;
  const days = repo?.activity.days ?? user?.days ?? [];
  const hours = repo?.activity.hours ?? user?.hours ?? [];
  const biggest = repo?.biggestCommit ?? user?.biggestCommit;
  const languages = repo?.topLanguages ?? user?.topLanguages ?? [];
  const files = repo?.hotspots ?? user?.topFiles ?? [];
  const clean = (text: string): string => privacy.hideEmails ? text.replace(/[^\s<>]+@[^\s<>]+/g, '[email hidden]') : text;
  const title = repoPath ? (privacy.hideRepos ? 'A repository, wrapped' : `${clean(repoLabel(repoPath))}, wrapped`) : 'My year in commits';
  const subtitle = repoPath ? 'Repo Wrapped' : `Personal Wrapped · ${user?.reposCounted ?? 0} repositories`;
  const repos = user?.topRepos ?? [];
  const logoFor = (path: string): string | null => (privacy.hideRepos ? null : logos[path] ?? null);
  const stripLogos = repoPath ? [] : repos.map((entry) => logoFor(entry.repo)).filter((url): url is string => Boolean(url)).slice(0, 3);
  const shownIdentity = privacy.hideIdentity || !identity ? null : { ...identity, email: privacy.hideEmails ? null : identity.email };
  const base = { title, subtitle, rangeLabel, logoUrl: privacy.hideRepos ? null : logoUrl, logos: stripLogos, ...(shownIdentity ? { identity: shownIdentity } : {}) };
  if (total === 0) return [{ ...base, tiles: [{ label: 'Commits', value: '0' }], section: { title: 'A quiet chapter', rows: [{ label: 'No commits in this range', value: 0, text: 'Try another range' }] } }];
  const busiest = days.filter((day) => day.count > 0).reduce<DayCount | null>((best, day) => !best || day.count > best.count ? day : best, null);
  const peakHour = hours.length && Math.max(...hours) > 0 ? hours.indexOf(Math.max(...hours)) : null;
  const streak = longestStreak(days);
  const rhythm: StatsCardTile[] = records ? [
    ...(records.busiestMonth ? [{ label: 'Busiest month', value: records.busiestMonth.month }] : []),
    { label: 'Weekend · night share', value: `${percent(records.weekendShare)} · ${percent(records.nightShare)}` },
    { label: 'Median commit size', value: `${formatCompact(records.medianCommitLines)} lines` },
    { label: 'Solo files', value: formatCompact(records.soloFiles) },
  ] : [];
  const overview: StatsCard = {
    ...base,
    tiles: [
      { label: total === 1 ? 'Commit' : 'Commits', value: formatCompact(total) },
      { label: 'Longest streak', value: `${streak} ${streak === 1 ? 'day' : 'days'}` },
      ...(busiest ? [{ label: 'Busiest day', value: busiest.day }] : []),
      ...(peakHour !== null ? [{ label: 'Busiest hour · author local', value: `${String(peakHour).padStart(2, '0')}:00` }] : []),
    ],
    section: languages.length ? { title: 'Top languages · lines changed', rows: languages.filter((language) => language.loc > 0).slice(0, 5).map((language) => ({ label: clean(language.name), value: language.loc, text: `${formatCompact(language.loc)} lines` })) } : null,
  };
  const cards = [overview];

  if (repoPath && repo && records && records.contributors > 1) {
    const merged = new Map<string, { name: string; email: string; commits: number; lines: number; best: number }>();
    for (const person of repo.contributors) {
      const key = person.email.toLowerCase();
      const entry = merged.get(key) ?? { name: person.name, email: person.email, commits: 0, lines: 0, best: -1 };
      entry.commits += person.commits;
      entry.lines += person.additions + person.deletions;
      if (person.commits > entry.best) { entry.best = person.commits; entry.name = person.name; }
      merged.set(key, entry);
    }
    const maintainers: StatsCardRow[] = [...merged.values()].sort((a, b) => b.commits - a.commits).slice(0, 5).map((person) => ({
      label: clean(person.name),
      value: person.commits,
      text: `${formatCompact(person.commits)} commits · ${formatCompact(person.lines)} lines`,
      email: privacy.hideEmails ? null : person.email,
      avatar: avatars[person.email.toLowerCase()] ?? null,
    }));
    cards.push({
      ...base, subtitle: 'The people behind it',
      tiles: [
        ...(records.topByCommits ? [{ label: 'Most commits', value: clean(records.topByCommits.name) }] : []),
        ...(records.topByLines ? [{ label: 'Most lines changed', value: clean(records.topByLines.name) }] : []),
        { label: 'Bus factor', value: String(records.busFactor) },
        { label: 'Contributors · newcomers', value: `${records.contributors} · ${records.newcomers}` },
      ],
      section: maintainers.length ? { title: 'Top maintainers · commits', rows: maintainers } : null,
    });
  }

  if (!repoPath && repos.length > 0) {
    const top = repos[0];
    cards.push({
      ...base, subtitle: 'Where the work happened',
      tiles: [
        { label: 'Repositories', value: String(user?.reposCounted ?? repos.length) },
        { label: 'Most active repository', value: privacy.hideRepos ? 'Repository 1' : clean(repoLabel(top.repo)) },
        { label: 'Share of commits · top repository', value: `${Math.round((top.commits / Math.max(1, total)) * 100)}%` },
      ],
      section: { title: 'Most active repositories', rows: repos.slice(0, 5).map((entry, index) => ({ label: privacy.hideRepos ? `Repository ${index + 1}` : clean(repoLabel(entry.repo)), value: entry.commits, text: `${formatCompact(entry.commits)} commits`, logoUrl: logoFor(entry.repo) })) },
    });
  }

  const big = repo?.biggestCommits ?? user?.biggestCommits ?? null;
  const seen = new Set<string>();
  const bigCommits = [...(big?.byLines ?? []), ...(big?.byFiles ?? [])].filter((commit: BigCommit) => !seen.has(commit.oid) && seen.add(commit.oid)).slice(0, 5);
  const biggestLines = records?.biggestByLines?.lines ?? big?.byLines[0]?.lines ?? biggest?.lines ?? 0;
  const biggestFiles = records?.biggestByFiles?.files ?? big?.byFiles[0]?.files ?? 0;
  const craftTiles: StatsCardTile[] = [
    ...(biggestLines ? [{ label: 'Biggest commit · lines changed', value: formatCompact(biggestLines) }] : []),
    ...(biggestFiles ? [{ label: 'Biggest commit · files changed', value: formatCompact(biggestFiles) }] : []),
    ...(!records && biggest?.lines ? [{ label: 'Committed on', value: new Date(biggest.ts * 1000).toISOString().slice(0, 10) }] : []),
    ...(records ? [
      { label: 'Net lines', value: `+${formatCompact(records.netLines.added)} / −${formatCompact(records.netLines.deleted)}` },
      ...(records.biggestRelease ? [{ label: 'Biggest release', value: `${records.biggestRelease.tag} · ${formatCompact(records.biggestRelease.commits)} commits` }] : []),
    ] : []),
  ];
  const fileRows = (): StatsCardRow[] => files.slice(0, 5).map((file, index) => ({ label: privacy.hideFiles ? `File ${index + 1}` : clean(file.path), value: file.commits, text: `${formatCompact(file.commits)} commits` }));
  const commitRows: StatsCardRow[] = bigCommits.map((commit) => ({
    label: privacy.hideFiles ? `Commit ${commit.oid.slice(0, 7)}` : clean(commit.summary),
    value: commit.lines,
    text: `${formatCompact(commit.lines)} lines · ${formatCompact(commit.files)} files`,
  }));
  const craftSubtitle = 'The work that moved things forward';
  if (commitRows.length > 0) {
    cards.push({ ...base, subtitle: craftSubtitle, tiles: craftTiles, section: { title: 'Biggest commits', rows: commitRows } });
    if (files.length || rhythm.length) cards.push({ ...base, subtitle: 'Where the work kept returning', tiles: rhythm, section: files.length ? { title: 'Most touched files', rows: fileRows() } : null });
  } else if (files.length || craftTiles.length) {
    cards.push({ ...base, subtitle: craftSubtitle, tiles: craftTiles, section: files.length ? { title: 'Most touched files', rows: fileRows() } : null });
    if (rhythm.length) cards.push({ ...base, subtitle: 'Your rhythm', tiles: rhythm, section: null });
  }

  const runs = agents.runs.filter((run) => !repoPath || run.repo.replaceAll('\\', '/').replace(/\/$/, '') === repoPath.replaceAll('\\', '/').replace(/\/$/, ''));
  if (runs.length > 0) cards.push({
    ...base, subtitle: 'Your tools, your craft',
    tiles: [{ label: 'Agent runs', value: String(runs.length) }, { label: 'Commits', value: formatCompact(total) }],
    section: { title: 'Runs and commits are independent, not attribution', rows: [{ label: 'Agent runs launched from gitmoire', value: runs.length, text: String(runs.length) }, { label: repoPath ? 'Repository commits' : 'Your commits', value: total, text: formatCompact(total) }] },
  });

  return cards;
};

export const wrappedFileBase = (repoPath: string | null, privacy: WrappedPrivacy): string =>
  !repoPath || privacy.hideRepos ? 'gitmoire-wrapped' : `${privacy.hideEmails ? repoLabel(repoPath).replace(/[^\s<>]+@[^\s<>]+/g, 'email-hidden') : repoLabel(repoPath)}-wrapped`;
