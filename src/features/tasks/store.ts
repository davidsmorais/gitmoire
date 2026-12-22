import { useMemo } from 'react';
import { create } from 'zustand';
import {
  EMPTY_TASK_PROVIDER_RESULTS,
  disconnectMessage,
  filterTasks,
  getTaskProvider,
  listTaskProviders,
  listTasksFromProvider,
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
    title: 'Prioritize inbox tasks when the Linear API rate-limits',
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

function taskProviderEnabled(id: string): boolean {
  return !useSettings.getState().isTaskProviderDisabled(id);
}

const loadInFlightBySource = new Map<string, Promise<void>>();

function mergeProviderResults(
  previous: TaskProviderListResult[],
  updates: TaskProviderListResult[],
): TaskProviderListResult[] {
  const map = new Map(previous.map((entry) => [entry.provider, entry]));
  for (const entry of updates) map.set(entry.provider, entry);
  return orderProviderResults(map);
}

function orderProviderResults(map: Map<string, TaskProviderListResult>): TaskProviderListResult[] {
  const order = listTaskProviders().map((provider) => provider.meta.id);
  return order.filter((id) => map.has(id)).map((id) => map.get(id)!);
}

function repoSensitiveProviderIds(): string[] {
  return listTaskProviders()
    .filter((provider) => provider.meta.capabilities.reloadOnRepoChange)
    .map((provider) => provider.meta.id);
}

function bucketForFullLoad(
  fetched: TaskProviderListResult[],
  previous: TaskProviderListResult[],
  loadStartRepoReloadSeq: number,
  currentRepoReloadSeq: number,
  enabled: (id: string) => boolean,
): TaskProviderListResult[] {
  const map = new Map(
    fetched.filter((entry) => enabled(entry.provider)).map((entry) => [entry.provider, entry]),
  );
  if (currentRepoReloadSeq !== loadStartRepoReloadSeq) {
    for (const id of repoSensitiveProviderIds()) {
      if (!enabled(id)) {
        map.delete(id);
        continue;
      }
      const cached = previous.find((entry) => entry.provider === id);
      if (cached && enabled(cached.provider)) map.set(id, cached);
    }
  }
  return orderProviderResults(map);
}

function tasksMdExistsFromEntry(entry: TaskProviderListResult | undefined): boolean | null {
  if (!entry) return null;
  if (entry.connect.kind === 'connected') return true;
  if (entry.connect.kind === 'disconnected' && entry.connect.reason === 'not_configured') return false;
  return null;
}

function applyTasksMdExists(
  repoPath: string | null,
  bucket: TaskProviderListResult[],
  current: Record<string, boolean>,
): Record<string, boolean> {
  if (!repoPath) return current;
  const exists = tasksMdExistsFromEntry(bucket.find((entry) => entry.provider === 'tasks-md'));
  if (exists === null) return current;
  return { ...current, [repoPath]: exists };
}

interface TasksState {
  cacheBySource: Record<string, TaskProviderListResult[]>;
  loadedAtBySource: Record<string, number>;
  loadGenerationBySource: Record<string, number>;
  repoReloadSeqBySource: Record<string, number>;
  loading: boolean;
  selected: Task | null;
  selectedRepoPath: string | null;
  tasksMdExistsByRepo: Record<string, boolean>;
  lastLoadTarget: { repoPath: string | null; projectId: string | null } | null;
  load: (repoPath: string | null, projectId: string | null, force?: boolean) => Promise<void>;
  reloadRepoSensitiveProviders: (repoPath: string | null, projectId: string | null) => Promise<void>;
  onProviderToggle: () => Promise<void>;
  select: (task: Task | null, repoPath?: string | null) => void;
  syncSelectionAfterLoad: (repoPath: string | null, results: TaskProviderListResult[]) => void;
  probeTasksMd: (repoPath: string | null) => Promise<void>;
  reset: () => void;
}

export const useTasks = create<TasksState>((set, get) => ({
  cacheBySource: {},
  loadedAtBySource: {},
  loadGenerationBySource: {},
  repoReloadSeqBySource: {},
  loading: false,
  selected: null,
  selectedRepoPath: null,
  tasksMdExistsByRepo: {},
  lastLoadTarget: null,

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

  load: (repoPath, projectId, force = false) => {
    const sourceKey = tasksSourceCacheKey(repoPath, projectId);
    set({ lastLoadTarget: { repoPath, projectId } });
    if (!force) {
      const inFlight = loadInFlightBySource.get(sourceKey);
      if (inFlight) return inFlight;
      if (
        get().cacheBySource[sourceKey]?.length &&
        Date.now() - (get().loadedAtBySource[sourceKey] ?? 0) < 60_000
      ) {
        return Promise.resolve();
      }
    }
    let release!: () => void;
    const tracked = new Promise<void>((resolve) => {
      release = resolve;
    });
    loadInFlightBySource.set(sourceKey, tracked);
    const run = async () => {
      if (!isTauri()) {
        if (repoPath) {
          set((state) => ({ tasksMdExistsByRepo: { ...state.tasksMdExistsByRepo, [repoPath]: true } }));
        }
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
          tasksMdExistsByRepo: applyTasksMdExists(repoPath, bucket, state.tasksMdExistsByRepo),
        }));
        get().syncSelectionAfterLoad(repoPath, bucket);
        return;
      }
      const loadStartRepoReloadSeq = get().repoReloadSeqBySource[sourceKey] ?? 0;
      const generation = (get().loadGenerationBySource[sourceKey] ?? 0) + 1;
      set((state) => ({
        loading: true,
        loadGenerationBySource: { ...state.loadGenerationBySource, [sourceKey]: generation },
      }));
      try {
        const ctx = buildTaskProviderContext(repoPath, projectId);
        const providers = listTaskProviders();
        const enabled = (id: string) => taskProviderEnabled(id);
        const fetched = await listTasksFromProviders(providers, ctx, { projectId }, enabled);
        if (get().loadGenerationBySource[sourceKey] !== generation) return;
        const currentRepoReloadSeq = get().repoReloadSeqBySource[sourceKey] ?? 0;
        const previous = get().cacheBySource[sourceKey] ?? [];
        const bucket = bucketForFullLoad(
          fetched,
          previous,
          loadStartRepoReloadSeq,
          currentRepoReloadSeq,
          enabled,
        );
        set((state) => ({
          cacheBySource: { ...state.cacheBySource, [sourceKey]: bucket },
          loadedAtBySource: { ...state.loadedAtBySource, [sourceKey]: Date.now() },
          loading: false,
          tasksMdExistsByRepo: applyTasksMdExists(repoPath, bucket, state.tasksMdExistsByRepo),
        }));
        get().syncSelectionAfterLoad(repoPath, bucket);
      } catch {
        if (get().loadGenerationBySource[sourceKey] === generation) {
          set({ loading: false });
        }
      }
    };
    void run().finally(() => {
      release();
      if (loadInFlightBySource.get(sourceKey) === tracked) loadInFlightBySource.delete(sourceKey);
    });
    return tracked;
  },

  reloadRepoSensitiveProviders: async (repoPath, projectId) => {
    if (!repoPath || !isTauri()) return;
    const providers = listTaskProviders().filter((provider) => provider.meta.capabilities.reloadOnRepoChange);
    const active = providers.filter((provider) => taskProviderEnabled(provider.meta.id));
    if (active.length === 0) return;
    const sourceKey = tasksSourceCacheKey(repoPath, projectId);
    const seq = (get().repoReloadSeqBySource[sourceKey] ?? 0) + 1;
    set((state) => ({
      repoReloadSeqBySource: { ...state.repoReloadSeqBySource, [sourceKey]: seq },
    }));
    const ctx = buildTaskProviderContext(repoPath, projectId);
    const updates = await Promise.all(
      active.map((provider) => listTasksFromProvider(provider, ctx, { projectId })),
    );
    if (get().repoReloadSeqBySource[sourceKey] !== seq) return;
    set((state) => {
      const previous = state.cacheBySource[sourceKey] ?? [];
      const merged = mergeProviderResults(previous, updates);
      return {
        cacheBySource: { ...state.cacheBySource, [sourceKey]: merged },
        tasksMdExistsByRepo: applyTasksMdExists(repoPath, merged, state.tasksMdExistsByRepo),
      };
    });
    get().syncSelectionAfterLoad(repoPath, get().cacheBySource[sourceKey] ?? []);
  },

  onProviderToggle: async () => {
    const enabled = (id: string) => taskProviderEnabled(id);
    set((state) => {
      const cacheBySource: Record<string, TaskProviderListResult[]> = {};
      for (const [key, bucket] of Object.entries(state.cacheBySource)) {
        cacheBySource[key] = bucket.filter((entry) => enabled(entry.provider));
      }
      return { cacheBySource, loadedAtBySource: {} };
    });
    const target = get().lastLoadTarget;
    if (target) await get().load(target.repoPath, target.projectId, true);
  },

  select: (task, repoPath = null) =>
    set({ selected: task, selectedRepoPath: task ? (repoPath ?? get().selectedRepoPath) : null }),

  syncSelectionAfterLoad: (repoPath, results) => {
    const { selected, selectedRepoPath } = get();
    if (!selected || selectedRepoPath !== repoPath) return;
    const flat = results.flatMap((entry) => entry.tasks);
    const still = flat.find((task) => task.provider === selected.provider && task.id === selected.id);
    if (!still) set({ selected: null, selectedRepoPath: null });
    else if (still !== selected) set({ selected: still });
  },

  reset: () => {
    loadInFlightBySource.clear();
    set({
      cacheBySource: {},
      loadedAtBySource: {},
      loadGenerationBySource: {},
      repoReloadSeqBySource: {},
      loading: false,
      selected: null,
      selectedRepoPath: null,
      tasksMdExistsByRepo: {},
      lastLoadTarget: null,
    });
  },
}));

export function useTaskResultsFiltered(
  repoPath: string | null,
  projectId: string | null,
  query: TaskListQuery,
): TaskProviderListResult[] {
  const sourceKey = tasksSourceCacheKey(repoPath, projectId);
  const raw = useTasks((s) => s.cacheBySource[sourceKey] ?? EMPTY_TASK_PROVIDER_RESULTS);
  const taskProviderDisabled = useSettings((s) => s.taskProviderDisabled);
  return useMemo(
    () =>
      raw
        .filter((entry) => !taskProviderDisabled[entry.provider])
        .map((entry) => ({
          ...entry,
          tasks: filterTasks(entry.tasks, query),
        })),
    [raw, query, taskProviderDisabled],
  );
}

export function providerStatusMessage(result: TaskProviderListResult, query?: TaskListQuery): string | null {
  if (result.error) return result.error.message || taskProviderErrorMessage(result.error.code);
  if (result.connect.kind === 'disconnected') {
    return disconnectMessage(result.provider, result.connect.reason, getTaskProvider);
  }
  if (result.connect.kind === 'error') {
    return result.connect.message || taskProviderErrorMessage(result.connect.code);
  }
  if (result.connect.kind === 'connected' && result.tasks.length === 0) {
    if (query?.status === 'done') {
      const provider = getTaskProvider(result.provider);
      if (provider && !provider.meta.capabilities.supportsDoneTasks) {
        return provider.meta.doneFilterEmptyHint ?? 'This provider does not list done tasks.';
      }
    }
    return 'No tasks';
  }
  return null;
}
