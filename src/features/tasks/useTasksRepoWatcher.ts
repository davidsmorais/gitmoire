import { useEffect } from 'react';
import { listen } from '@/core/ipc';
import { listTaskProviders } from '@darkmagicstudios/core';
import { useTasks } from './store';

export function useTasksRepoWatcher(repoPath: string | null, linearProjectId: string | null) {
  useEffect(() => {
    if (!repoPath) return;
    let drop = () => {};
    void listen('repo-changed', () => {
      const providers = listTaskProviders().filter((provider) => provider.meta.capabilities.reloadOnRepoChange);
      if (providers.length === 0) return;
      void useTasks.getState().load(repoPath, linearProjectId, true);
    }).then((unlisten) => {
      drop = unlisten;
    });
    return () => drop();
  }, [repoPath, linearProjectId]);
}
