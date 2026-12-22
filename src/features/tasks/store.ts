import { useMemo } from 'react';
import { create } from 'zustand';
import {
  EMPTY_TASK_PROVIDER_RESULTS,
  filterTasks,
  listTaskProviders,
  listTasksFromProviders,
  taskProviderErrorMessage,
  type Task,
  type TaskListQuery,
  type TaskProviderListResult,
} from '@darkmagicstudios/core';
import { isTauri, ipc } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';
import { buildTaskProviderContext } from './context';
import './context';

const DEMO_TASKS: Task[] = [
  {
    id: 'fix-graph-lanes',
    key: 'DEM-42',
    title: 'Graph lanes overlap after a large octopus merge',
    status: 'open',
    url: 'https://linear.app/demo/issue/DEM-42',
    provider: 'linear',
    group: 'Demo App',
    description: 'Lane assignment collides when more than eight heads are visible.',
    priority: 2,
    labels: ['graph'],
    stateName: 'In progress',
  },
  {
    id: 'ship-tasks-panel',
    key: null,
    title: 'Wire TASKS.md into the unified panel',
    status: 'open',
    url: null,
    provider: 'tasks-md',
    group: 'DMS-583',
  },
  {
    id: 'docs-tasks',
    key: null,
    title: 'Document TASKS.md format',
    status: 'done',
    url: null,
    provider: 'tasks-md',
    group: 'DMS-583',
  },
];

export function tasksSourceCacheKey(repoPath: string | null, projectId: string | null): string {
  return `${repoPath ?? ''}\0${projectId ?? ''}`;
}

function tasksMdPath(repoPath: string): string {
  const sep = repoPath.endsWith('/') ? '' : '/';
  return `${repoPath}${sep}TASKS.md`;
}

interface TasksState {
  cacheBySource: Record<string, TaskProviderListResult[]>;
  loadedAtBySource: Record<string, number>;
  loadGenerationBySource: Record<string, number>;
  loading: boolean;
  selected: Task | null;
  selectedRepoPath: string | null;
  tasksMdExistsByRepo: Record<string, boolean>;
  load: (repoPath: string | null, projectId: string | null, force?: boolean) => Promise<void>;
  select: (task: Task | null, repoPath?: string | null) => void;
  clearSelectionForRepo: (repoPath: string | null) => void;
  syncSelectionAfterLoad: (repoPath: string | null, results: TaskProviderListResult[]) => void;
  probeTasksMd: (repoPath: string | null) => Promise<void>;
  reset: () => void;
}

export const useTasks = create<TasksState>((set, get) => ({
  cacheBySource: {},
  loadedAtBySource: {},
  loadGenerationBySource: {},
  loading: false,
  selected: null,
  selectedRepoPath: null,
  tasksMdExistsByRepo: {},

  probeTasksMd: async (repoPath) => {
    if (!repoPath) return;
    if (!isTauri()) {
      set((state) => ({ tasksMdExistsByRepo: { ...state.tasksMdExistsByRepo, [repoPath]: true } }));
      return;
    }
    try {
      const [exists] = await ipc.pathsExist([tasksMdPath(repoPath)]);
      set((state) => ({ tasksMdExistsByRepo: { ...state.tasksMdExistsByRepo, [repoPath]: exists } }));
    } catch {
      set((state) => ({ tasksMdExistsByRepo: { ...state.tasksMdExistsByRepo, [repoPath]: false } }));
    }
  },

  load: async (repoPath, projectId, force = false) => {
    const sourceKey = tasksSourceCacheKey(repoPath, projectId);
    if (!force && get().cacheBySource[sourceKey]?.length && Date.now() - (get().loadedAtBySource[sourceKey] ?? 0) < 60_000) {
      return;
    }
    if (!isTauri()) {
      const bucket: TaskProviderListResult[] = [
        {
          provider: 'linear',
          tasks: DEMO_TASKS.filter((task) => task.provider === 'linear'),
          error: null,
          connect: { kind: 'connected' },
        },
        {
          provider: 'tasks-md',
          tasks: DEMO_TASKS.filter((task) => task.provider === 'tasks-md'),
          error: null,
          connect: { kind: 'connected' },
        },
      ];
      set((state) => ({
        cacheBySource: { ...state.cacheBySource, [sourceKey]: bucket },
        loadedAtBySource: { ...state.loadedAtBySource, [sourceKey]: Date.now() },
      }));
      get().syncSelectionAfterLoad(repoPath, bucket);
      return;
    }
    const generation = (get().loadGenerationBySource[sourceKey] ?? 0) + 1;
    set((state) => ({
      loading: true,
      loadGenerationBySource: { ...state.loadGenerationBySource, [sourceKey]: generation },
    }));
    try {
      const ctx = buildTaskProviderContext(repoPath, projectId);
      const providers = listTaskProviders();
      const enabled = (id: string) => !useSettings.getState().isTaskProviderDisabled(id);
      const bucket = await listTasksFromProviders(providers, ctx, { projectId }, enabled);
      if (get().loadGenerationBySource[sourceKey] !== generation) return;
      set((state) => ({
        cacheBySource: { ...state.cacheBySource, [sourceKey]: bucket },
        loadedAtBySource: { ...state.loadedAtBySource, [sourceKey]: Date.now() },
        loading: false,
      }));
      const tasksMd = bucket.find((entry) => entry.provider === 'tasks-md');
      if (repoPath && tasksMd?.connect.kind === 'connected') {
        set((state) => ({ tasksMdExistsByRepo: { ...state.tasksMdExistsByRepo, [repoPath]: true } }));
      }
      get().syncSelectionAfterLoad(repoPath, bucket);
    } catch {
      if (get().loadGenerationBySource[sourceKey] === generation) {
        set({ loading: false });
      }
    }
  },

  select: (task, repoPath = null) =>
    set({ selected: task, selectedRepoPath: task ? (repoPath ?? get().selectedRepoPath) : null }),

  clearSelectionForRepo: (repoPath) => {
    const { selected, selectedRepoPath } = get();
    if (selected && selectedRepoPath === repoPath) {
      set({ selected: null, selectedRepoPath: null });
    }
  },

  syncSelectionAfterLoad: (repoPath, results) => {
    const { selected, selectedRepoPath } = get();
    if (!selected || selectedRepoPath !== repoPath) return;
    const flat = results.flatMap((entry) => entry.tasks);
    const still = flat.find((task) => task.provider === selected.provider && task.id === selected.id);
    if (!still) set({ selected: null, selectedRepoPath: null });
    else if (still !== selected) set({ selected: still });
  },

  reset: () =>
    set({
      cacheBySource: {},
      loadedAtBySource: {},
      loadGenerationBySource: {},
      loading: false,
      selected: null,
      selectedRepoPath: null,
      tasksMdExistsByRepo: {},
    }),
}));

export function useTaskResultsFiltered(
  repoPath: string | null,
  projectId: string | null,
  query: TaskListQuery,
): TaskProviderListResult[] {
  const sourceKey = tasksSourceCacheKey(repoPath, projectId);
  const raw = useTasks((s) => s.cacheBySource[sourceKey] ?? EMPTY_TASK_PROVIDER_RESULTS);
  return useMemo(
    () =>
      raw.map((entry) => ({
        ...entry,
        tasks: filterTasks(entry.tasks, query),
      })),
    [raw, query],
  );
}

export function providerStatusMessage(result: TaskProviderListResult, query?: TaskListQuery): string | null {
  if (result.error) return result.error.message || taskProviderErrorMessage(result.error.code);
  if (result.connect.kind === 'disconnected') {
    const provider = listTaskProviders().find((entry) => entry.meta.id === result.provider);
    return provider?.meta.disconnectedHint ?? 'Provider not connected.';
  }
  if (result.connect.kind === 'error') {
    return result.connect.message || taskProviderErrorMessage(result.connect.code);
  }
  if (result.connect.kind === 'connected' && result.tasks.length === 0) {
    if (query?.status === 'done') {
      const provider = listTaskProviders().find((entry) => entry.meta.id === result.provider);
      if (provider && !provider.meta.capabilities.supportsDoneTasks) {
        return provider.meta.doneFilterEmptyHint ?? 'This provider does not list done tasks.';
      }
    }
    return 'No tasks';
  }
  return null;
}
