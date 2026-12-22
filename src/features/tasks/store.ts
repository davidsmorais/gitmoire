import { create } from 'zustand';
import {
  listTaskProviders,
  listTasksFromProviders,
  taskProviderErrorMessage,
  type Task,
  type TaskListQuery,
  type TaskProviderListResult,
} from '@darkmagicstudios/core';
import { isTauri } from '@/core/ipc';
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

function cacheKey(repoPath: string | null, query: TaskListQuery): string {
  return `${repoPath ?? ''}\0${query.status ?? 'all'}\0${query.search ?? ''}`;
}

interface TasksState {
  cacheByKey: Record<string, TaskProviderListResult[]>;
  loadedAtByKey: Record<string, number>;
  loading: boolean;
  selected: Task | null;
  load: (repoPath: string | null, projectId: string | null, query?: TaskListQuery, force?: boolean) => Promise<void>;
  select: (task: Task | null) => void;
  resultsFor: (repoPath: string | null, query?: TaskListQuery) => TaskProviderListResult[];
  tasksFor: (repoPath: string | null, query?: TaskListQuery) => Task[];
  reset: () => void;
}

export const useTasks = create<TasksState>((set, get) => ({
  cacheByKey: {},
  loadedAtByKey: {},
  loading: false,
  selected: null,

  load: async (repoPath, projectId, query = {}, force = false) => {
    const key = cacheKey(repoPath, query);
    if (!force && get().cacheByKey[key]?.length && Date.now() - (get().loadedAtByKey[key] ?? 0) < 60_000) {
      return;
    }
    if (!isTauri()) {
      const filtered = DEMO_TASKS.filter((task) => {
        if (query.status === 'open' && task.status === 'done') return false;
        if (query.status === 'done' && task.status !== 'done') return false;
        const search = query.search?.trim().toLowerCase();
        if (!search) return true;
        return `${task.key ?? ''} ${task.title} ${task.group ?? ''}`.toLowerCase().includes(search);
      });
      const bucket: TaskProviderListResult[] = [
        {
          provider: 'linear',
          tasks: filtered.filter((task) => task.provider === 'linear'),
          error: null,
          connect: { kind: 'connected' },
        },
        {
          provider: 'tasks-md',
          tasks: filtered.filter((task) => task.provider === 'tasks-md'),
          error: null,
          connect: { kind: 'connected' },
        },
      ];
      set((state) => ({
        cacheByKey: { ...state.cacheByKey, [key]: bucket },
        loadedAtByKey: { ...state.loadedAtByKey, [key]: Date.now() },
      }));
      return;
    }
    set({ loading: true });
    try {
      const ctx = buildTaskProviderContext(repoPath, projectId);
      const providers = listTaskProviders();
      const enabled = (id: string) => !useSettings.getState().isTaskProviderDisabled(id);
      const bucket = await listTasksFromProviders(providers, ctx, query, enabled);
      set((state) => ({
        cacheByKey: { ...state.cacheByKey, [key]: bucket },
        loadedAtByKey: { ...state.loadedAtByKey, [key]: Date.now() },
        loading: false,
      }));
    } catch {
      set({ loading: false });
    }
  },

  select: (task) => set({ selected: task }),

  resultsFor: (repoPath, query = {}) => get().cacheByKey[cacheKey(repoPath, query)] ?? [],

  tasksFor: (repoPath, query = {}) => get().resultsFor(repoPath, query).flatMap((entry) => entry.tasks),

  reset: () => set({ cacheByKey: {}, loadedAtByKey: {}, loading: false, selected: null }),
}));

export function providerStatusMessage(result: TaskProviderListResult): string | null {
  if (result.error) return result.error.message || taskProviderErrorMessage(result.error.code);
  if (result.connect.kind === 'disconnected') {
    if (result.provider === 'linear') return 'Connect Linear in Settings → Issues.';
    if (result.provider === 'tasks-md') return 'Add TASKS.md to the repository root.';
    return 'Provider not connected.';
  }
  if (result.connect.kind === 'error') {
    return result.connect.message || taskProviderErrorMessage(result.connect.code);
  }
  if (result.tasks.length === 0 && result.connect.kind === 'connected') return 'No tasks';
  return null;
}