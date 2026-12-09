import { useEffect, useState } from 'react';
import type { RepoRecords, RepoStats } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { authorsQuery, selectAuthors, subjectOf, useAuthorFilter } from './authorFilterStore';
import { loadAvatarMap, loadIdentityImage } from './identityImages';
import type { StatsCardIdentity } from './exportFiles';
import { buildStatsQuery, useStats } from './store';

export interface WrappedExtras {
  repo: RepoStats | null;
  records: RepoRecords | null;
  identity: StatsCardIdentity | null;
  avatars: Record<string, CanvasImageSource>;
}

const EMPTY: WrappedExtras = { repo: null, records: null, identity: null, avatars: {} };
const TOP_AVATARS = 5;

export const useWrappedExtras = (open: boolean, repoPath: string | null, repoMode: boolean, base: RepoStats | null): WrappedExtras & { loading: boolean } => {
  const preset = useStats((state) => state.preset);
  const excludeMerges = useStats((state) => state.excludeMerges);
  const dateRange = useStats((state) => state.dateRange);
  const selected = useAuthorFilter(selectAuthors(repoMode ? repoPath : null));
  const [extras, setExtras] = useState<WrappedExtras>(EMPTY);
  const [loading, setLoading] = useState(false);
  const selectedKey = selected.join('\n');

  useEffect(() => {
    if (!open) return;
    let live = true;
    setLoading(true);
    const run = async (): Promise<WrappedExtras> => {
      const query = { ...buildStatsQuery(preset, excludeMerges, undefined, dateRange), authors: authorsQuery(selected) };
      if (repoMode && repoPath) {
        const [repo, records] = await Promise.all([
          selected.length > 0 ? ipc.statsRepo(repoPath, query) : Promise.resolve(base),
          ipc.statsRecords(repoPath, query).catch(() => null),
        ]);
        const subject = subjectOf(selected, base?.contributors ?? []);
        const people = [
          ...(base?.contributors ?? []).slice(0, TOP_AVATARS),
          ...[records?.topByCommits, records?.topByLines].flatMap((entry) => (entry ? [entry] : [])),
        ];
        const [avatars, avatar] = await Promise.all([
          loadAvatarMap(people),
          subject ? loadIdentityImage(subject.email, subject.name).catch(() => null) : Promise.resolve(null),
        ]);
        return { repo, records, identity: subject ? { name: subject.name, email: subject.email, avatar } : null, avatars };
      }
      const [name, email, repoName, repoEmail] = await Promise.all([
        ipc.configGet(null, 'user.name'),
        ipc.configGet(null, 'user.email'),
        repoPath ? ipc.configGet(repoPath, 'user.name') : Promise.resolve(null),
        repoPath ? ipc.configGet(repoPath, 'user.email') : Promise.resolve(null),
      ]);
      const youName = (repoName || name || '').trim();
      const youEmail = (repoEmail || email || '').trim();
      if (!youName && !youEmail) return EMPTY;
      const avatar = await loadIdentityImage(youEmail, youName).catch(() => null);
      return { repo: null, records: null, identity: { name: youName || youEmail, email: youEmail || null, avatar }, avatars: {} };
    };
    run()
      .then((value) => live && setExtras(value))
      .catch(() => live && setExtras({ ...EMPTY, repo: base }))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [open, repoPath, repoMode, base, preset, excludeMerges, dateRange, selectedKey]);

  return { ...extras, loading };
};
