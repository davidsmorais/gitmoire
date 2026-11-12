import { useEffect, useState } from 'react';
import type { BranchInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

interface RepoBranches {
  branches: BranchInfo[];
  headBranch: string | null;
}

export const useRepoBranches = (repoPath: string | null, enabled = true): RepoBranches => {
  const [state, setState] = useState<RepoBranches>({ branches: [], headBranch: null });
  useEffect(() => {
    if (!enabled || !repoPath) {
      setState({ branches: [], headBranch: null });
      return;
    }
    let alive = true;
    void Promise.all([ipc.branches(repoPath), ipc.repoInfo(repoPath)])
      .then(([branches, info]) => {
        if (!alive) return;
        setState({ branches, headBranch: info.headBranch ?? null });
      })
      .catch(() => {
        if (alive) setState({ branches: [], headBranch: null });
      });
    return () => {
      alive = false;
    };
  }, [repoPath, enabled]);
  return state;
};
