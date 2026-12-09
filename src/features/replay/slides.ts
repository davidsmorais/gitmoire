import { ipc } from '@/core/ipc';
import { buildStatsQuery, collectIdentityEmails } from '@/features/stats/store';
import { useSettings } from '@/features/settings/store';
import type { StatsCard, StatsCardIdentity } from '@/features/stats/exportFiles';
import { buildWrappedCards } from '@/features/stats/wrapped';
import { authorsQuery, subjectOf } from '@/features/stats/authorFilterStore';
import { loadAvatarMap, loadIdentityImage } from '@/features/stats/identityImages';

const MAX_SLIDES = 3;
const TOP_AVATARS = 5;

export interface SlideRequest {
  mode: 'repo' | 'global';
  repoPath: string | null;
  paths: string[];
  since?: number;
  until?: number;
  rangeLabel: string;
  authors?: string[];
}

export async function loadReplaySlides({ mode, repoPath, paths, since, until, rangeLabel, authors = [] }: SlideRequest): Promise<StatsCard[]> {
  const base = buildStatsQuery('all', false, undefined, since !== undefined || until !== undefined ? { since: since ?? null, until: until ?? null } : null);
  const agents = await ipc.agentUsage({ since: base.since, until: base.until });
  const privacy = { hideRepos: false, hideFiles: false, hideEmails: true, hideIdentity: false };
  if (mode === 'repo' && repoPath) {
    const query = { ...base, authors: authorsQuery(authors) };
    const [everyone, repo, records] = await Promise.all([
      authors.length > 0 ? ipc.statsRepo(repoPath, base) : Promise.resolve(null),
      ipc.statsRepo(repoPath, query),
      ipc.statsRecords(repoPath, query).catch(() => null),
    ]);
    const subject = subjectOf(authors, (everyone ?? repo).contributors);
    const people = [...(everyone ?? repo).contributors.slice(0, TOP_AVATARS), ...[records?.topByCommits, records?.topByLines].flatMap((entry) => (entry ? [entry] : []))];
    const [avatars, avatar] = await Promise.all([
      loadAvatarMap(people),
      subject ? loadIdentityImage(subject.email, subject.name).catch(() => null) : Promise.resolve(null),
    ]);
    const identity: StatsCardIdentity | null = subject ? { name: subject.name, email: subject.email, avatar } : null;
    return buildWrappedCards({ repoPath, repo, user: null, agents, rangeLabel, privacy, records, identity, avatars }).filter(isReal).slice(0, MAX_SLIDES);
  }
  const [globalEmail, repoEmail, globalName, repoName] = await Promise.all([
    ipc.configGet(null, 'user.email'),
    repoPath ? ipc.configGet(repoPath, 'user.email') : Promise.resolve(null),
    ipc.configGet(null, 'user.name'),
    repoPath ? ipc.configGet(repoPath, 'user.name') : Promise.resolve(null),
  ]);
  const emails = collectIdentityEmails([globalEmail, repoEmail], useSettings.getState().statsAliases);
  const user = await ipc.statsUser(paths, emails, base);
  const youName = (repoName || globalName || '').trim();
  const youEmail = (repoEmail || globalEmail || '').trim();
  const identity: StatsCardIdentity | null =
    youName || youEmail ? { name: youName || youEmail, email: youEmail || null, avatar: await loadIdentityImage(youEmail, youName).catch(() => null) } : null;
  return buildWrappedCards({ repoPath: null, repo: null, user, agents, rangeLabel, privacy, identity }).filter(isReal).slice(0, MAX_SLIDES);
}

const isReal = (card: StatsCard) => card.section?.title !== 'A quiet chapter';
