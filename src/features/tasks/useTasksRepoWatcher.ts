import { useEffect } from 'react';
import { listen } from '@/core/ipc';
import { useTasks } from './store';

export function useTasksRepoWatcher(repoPath: string | null, linearProjectId: string | null) {
  useEffect(() => {
    if (!repoPath) return;
    let drop = () => {};
    void listen('repo-changed', () => {
      void useTasks.getState().load(repoPath, linearProjectId, { status: 'open' }, true);
    }).then((unlisten) => {
      drop = unlisten;
    });
    return () => drop();
  }, [repoPath, linearProjectId]);
}