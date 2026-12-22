import { classifyTaskProviderError } from './errors';
import type {
  Task,
  TaskListQuery,
  TaskProvider,
  TaskProviderContext,
  TaskProviderListResult,
} from './types';

export function filterTasks(tasks: Task[], query?: TaskListQuery): Task[] {
  let next = tasks;
  if (query?.status === 'open') next = next.filter((task) => task.status === 'open' || task.status === 'unknown');
  if (query?.status === 'done') next = next.filter((task) => task.status === 'done');
  const search = query?.search?.trim().toLowerCase();
  if (search) {
    next = next.filter((task) => {
      const hay = `${task.key ?? ''} ${task.title} ${task.group ?? ''}`.toLowerCase();
      return hay.includes(search);
    });
  }
  return next;
}

export async function listTasksFromProvider(
  provider: TaskProvider,
  ctx: TaskProviderContext,
  query?: TaskListQuery,
): Promise<TaskProviderListResult> {
  const connect = await provider.connect(ctx);
  if (connect.kind !== 'connected') {
    return {
      provider: provider.meta.id,
      tasks: [],
      error: connect.kind === 'error' ? { code: connect.code, message: connect.message } : null,
      connect,
    };
  }
  try {
    const tasks = filterTasks(await provider.listMyTasks(ctx, query), query);
    return { provider: provider.meta.id, tasks, error: null, connect };
  } catch (error) {
    const classified = classifyTaskProviderError(error);
    return {
      provider: provider.meta.id,
      tasks: [],
      error: classified,
      connect: { kind: 'error', code: classified.code, message: classified.message },
    };
  }
}

export async function listTasksFromProviders(
  providers: TaskProvider[],
  ctx: TaskProviderContext,
  query?: TaskListQuery,
  enabled?: (id: string) => boolean,
): Promise<TaskProviderListResult[]> {
  const active = providers.filter((provider) => (enabled ? enabled(provider.meta.id) : true));
  const results = await Promise.all(active.map((provider) => listTasksFromProvider(provider, ctx, query)));
  return results;
}

export function groupTasksByProviderAndProject(tasks: Task[]): Map<string, Map<string, Task[]>> {
  const outer = new Map<string, Map<string, Task[]>>();
  for (const task of tasks) {
    const providerMap = outer.get(task.provider) ?? new Map<string, Task[]>();
    const groupKey = task.group ?? '';
    const bucket = providerMap.get(groupKey) ?? [];
    bucket.push(task);
    providerMap.set(groupKey, bucket);
    outer.set(task.provider, providerMap);
  }
  return outer;
}