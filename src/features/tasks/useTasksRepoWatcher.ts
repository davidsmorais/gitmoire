import { useEffect } from 'react';
import { listen } from '@/core/ipc';
import { listTaskProviders } from '@darkmagicstudios/core';
import { useSettings } from '@/features/settings/store';
import { useTasks } from './store';

export function useTasksRepoWatcher(repoPath: string | null, linearProjectId: string | null) {
  const taskProviderDisabled = useSettings((s) => s.taskProviderDisabled);
  useEffect(() => {
    if (!repoPath) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    void listen('repo-changed', () => {
      const hasReloadable = listTaskProviders().some(
        (provider) =>
          provider.meta.capabilities.reloadOnRepoChange &&
          !useSettings.getState().isTaskProviderDisabled(provider.meta.id),
      );
      if (!hasReloadable) return;
      void useTasks.getState().reloadRepoSensitiveProviders(repoPath, linearProjectId);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [repoPath, linearProjectId, taskProviderDisabled]);
}
