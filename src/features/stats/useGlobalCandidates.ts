import { useMemo } from 'react';
import { useRepo } from '@/features/repository/store';
import { scopedPaths, useGlobalScope } from './globalScope';

export const useGlobalCandidates = () => {
  const current = useRepo((state) => state.repo?.path ?? null);
  const recents = useRepo((state) => state.recents);
  const selected = useGlobalScope((state) => state.selected);
  const candidates = useMemo(
    () => [...new Set([...(current ? [current] : []), ...recents.map((recent) => recent.path)])],
    [current, recents],
  );
  const active = useMemo(() => scopedPaths(candidates, selected), [candidates, selected]);
  return { candidates, active, selected };
};
