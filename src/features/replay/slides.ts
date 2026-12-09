import { ipc } from '@/core/ipc';
import { buildStatsQuery, collectIdentityEmails } from '@/features/stats/store';
import { useSettings } from '@/features/settings/store';
import type { StatsCard } from '@/features/stats/exportFiles';
import { buildWrappedCards } from '@/features/stats/wrapped';

const MAX_SLIDES = 3;

export interface SlideRequest {
  mode: 'repo' | 'global';
  repoPath: string | null;
  paths: string[];
  since?: number;
  until?: number;
  rangeLabel: string;
}

export async function loadReplaySlides({ mode, repoPath, paths, since, until, rangeLabel }: SlideRequest): Promise<StatsCard[]> {
  const query = buildStatsQuery('all', false, undefined, since !== undefined || until !== undefined ? { since: since ?? null, until: until ?? null } : null);
  const agents = await ipc.agentUsage({ since: query.since, until: query.until });
  const privacy = { hideRepos: false, hideFiles: false, hideEmails: true };
  if (mode === 'repo' && repoPath) {
    const repo = await ipc.statsRepo(repoPath, query);
    return buildWrappedCards({ repoPath, repo, user: null, agents, rangeLabel, privacy }).filter(isReal).slice(0, MAX_SLIDES);
  }
  const [globalEmail, repoEmail] = await Promise.all([
    ipc.configGet(null, 'user.email'),
    repoPath ? ipc.configGet(repoPath, 'user.email') : Promise.resolve(null),
  ]);
  const emails = collectIdentityEmails([globalEmail, repoEmail], useSettings.getState().statsAliases);
  const user = await ipc.statsUser(paths, emails, query);
  return buildWrappedCards({ repoPath: null, repo: null, user, agents, rangeLabel, privacy }).filter(isReal).slice(0, MAX_SLIDES);
}

const isReal = (card: StatsCard) => card.section?.title !== 'A quiet chapter';
