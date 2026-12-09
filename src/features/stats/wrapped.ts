import { formatCompact, longestActiveStreak as longestStreak, type AgentUsage, type DayCount, type RepoStats, type UserStats } from '@darkmagicstudios/core';
import { repoLabel } from './dates';
import type { StatsCard } from './exportFiles';

export interface WrappedPrivacy {
  hideRepos: boolean;
  hideFiles: boolean;
  hideEmails: boolean;
}

export const PRIVATE_WRAPPED: WrappedPrivacy = { hideRepos: true, hideFiles: true, hideEmails: true };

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
}

export const buildWrappedCards = ({ repoPath, repo, user, agents, rangeLabel, privacy, logoUrl, logos = {} }: WrappedInput): StatsCard[] => {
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
  const base = { title, subtitle, rangeLabel, logoUrl: privacy.hideRepos ? null : logoUrl, logos: stripLogos };
  if (total === 0) return [{ ...base, tiles: [{ label: 'Commits', value: '0' }], section: { title: 'A quiet chapter', rows: [{ label: 'No commits in this range', value: 0, text: 'Try another range' }] } }];
  const busiest = days.filter((day) => day.count > 0).reduce<DayCount | null>((best, day) => !best || day.count > best.count ? day : best, null);
  const peakHour = hours.length && Math.max(...hours) > 0 ? hours.indexOf(Math.max(...hours)) : null;
  const streak = longestStreak(days);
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
  if (files.length || biggest?.lines) cards.push({
    ...base, subtitle: 'The work that moved things forward',
    tiles: biggest?.lines ? [{ label: 'Biggest commit · lines changed', value: formatCompact(biggest.lines) }, { label: 'Committed on', value: new Date(biggest.ts * 1000).toISOString().slice(0, 10) }] : [],
    section: files.length ? { title: 'Most touched files', rows: files.slice(0, 5).map((file, index) => ({ label: privacy.hideFiles ? `File ${index + 1}` : clean(file.path), value: file.commits, text: `${formatCompact(file.commits)} commits` })) } : null,
  });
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
