import { useMemo } from 'react';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { globalCandidatePaths, sanitizeSelection, scopedPaths, useGlobalScope } from './globalScope';

export const useGlobalCandidates = () => {
  const current = useRepo((state) => state.repo?.path ?? null);
  const recents = useRepo((state) => state.recents);
  const storedSelected = useGlobalScope((state) => state.selected);
  const worktreeMainPaths = useUi((state) => state.worktreeMainPaths);
  const worktreeTabs = useUi((state) => state.worktreeTabs);
  const candidates = useMemo(
    () =>
      globalCandidatePaths(
        current,
        recents.map((recent) => recent.path),
        worktreeMainPaths,
        worktreeTabs,
      ),
    [current, recents, worktreeMainPaths, worktreeTabs],
  );
  const selected = useMemo(
    () => sanitizeSelection(storedSelected, candidates, worktreeMainPaths, worktreeTabs),
    [storedSelected, candidates, worktreeMainPaths, worktreeTabs],
  );
  const active = useMemo(() => scopedPaths(candidates, selected), [candidates, selected]);
  return { candidates, active, selected };
};
