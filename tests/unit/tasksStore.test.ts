import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_TASK_PROVIDER_RESULTS,
  type Task,
  type TaskProviderListResult,
} from '@darkmagicstudios/core';

const listTasksFromProviders = vi.hoisted(() => vi.fn());
const listTasksFromProvider = vi.hoisted(() => vi.fn());

const settingsMock = vi.hoisted(() => ({
  disabled: {} as Record<string, boolean>,
  isTaskProviderDisabled: (id: string) => Boolean(settingsMock.disabled[id]),
}));

vi.mock('@darkmagicstudios/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@darkmagicstudios/core')>();
  return {
    ...actual,
    listTasksFromProviders,
    listTasksFromProvider,
    listTaskProviders: () => actual.listTaskProviders(),
    getTaskProvider: (id: string) => actual.getTaskProvider(id),
  };
});

vi.mock('@/core/ipc', () => ({
  isTauri: () => true,
  ipc: {
    pathsExist: async () => [false],
    readFile: async () => '',
    httpRequest: async () => ({ status: 200, body: '{}' }),
    aiKeyGet: async () => 'key',
  },
}));

vi.mock('@/features/settings/store', () => ({
  useSettings: {
    getState: () => settingsMock,
  },
}));

const linearTask: Task = {
  id: 'linear-1',
  key: 'ENG-1',
  title: 'Linear task',
  status: 'open',
  url: null,
  provider: 'linear',
  group: 'G',
};

const mdTask: Task = {
  id: 'alpha',
  key: null,
  title: 'Alpha',
  status: 'open',
  url: null,
  provider: 'tasks-md',
  group: 'Md',
};

describe('tasks store cache', () => {
  beforeEach(async () => {
    listTasksFromProviders.mockReset();
    listTasksFromProvider.mockReset();
    settingsMock.disabled = {};
    const { useTasks } = await import('@/features/tasks/store');
    useTasks.getState().reset();
  });

  it('uses a stable empty constant for uncached source keys', async () => {
    const { useTasks } = await import('@/features/tasks/store');
    const pick = () => useTasks.getState().cacheBySource['missing'] ?? EMPTY_TASK_PROVIDER_RESULTS;
    expect(pick()).toBe(EMPTY_TASK_PROVIDER_RESULTS);
    expect(pick()).toBe(EMPTY_TASK_PROVIDER_RESULTS);
  });

  it('keeps the newer full load when an older response finishes last', async () => {
    let resolveSlow: (value: TaskProviderListResult[]) => void = () => {};
    const slow = new Promise<TaskProviderListResult[]>((resolve) => {
      resolveSlow = resolve;
    });
    listTasksFromProviders
      .mockImplementationOnce(() => slow)
      .mockResolvedValueOnce([
        {
          provider: 'linear',
          tasks: [linearTask],
          error: null,
          connect: { kind: 'connected' as const },
        },
      ]);
    const { useTasks } = await import('@/features/tasks/store');
    const first = useTasks.getState().load('/repo', 'proj', true);
    const second = useTasks.getState().load('/repo', 'proj', true);
    await second;
    resolveSlow([
      {
        provider: 'linear',
        tasks: [{ ...linearTask, id: 'stale' }],
        error: null,
        connect: { kind: 'connected' },
      },
    ]);
    await first;
    const bucket = useTasks.getState().cacheBySource['/repo\0proj'] ?? [];
    expect(bucket[0]?.tasks[0]?.id).toBe('linear-1');
  });

  it('reloads only repo-sensitive providers without refetching linear', async () => {
    listTasksFromProviders.mockResolvedValueOnce([
      {
        provider: 'linear',
        tasks: [linearTask],
        error: null,
        connect: { kind: 'connected' as const },
      },
      {
        provider: 'tasks-md',
        tasks: [mdTask],
        error: null,
        connect: { kind: 'connected' as const },
      },
    ]);
    listTasksFromProvider.mockResolvedValue({
      provider: 'tasks-md',
      tasks: [{ ...mdTask, title: 'Alpha revised' }],
      error: null,
      connect: { kind: 'connected' as const },
    });
    const { useTasks } = await import('@/features/tasks/store');
    await useTasks.getState().load('/repo', 'proj', true);
    await useTasks.getState().reloadRepoSensitiveProviders('/repo', 'proj');
    await useTasks.getState().reloadRepoSensitiveProviders('/repo', 'proj');
    await useTasks.getState().reloadRepoSensitiveProviders('/repo', 'proj');
    expect(listTasksFromProviders).toHaveBeenCalledTimes(1);
    expect(listTasksFromProvider).toHaveBeenCalledTimes(3);
    expect(listTasksFromProvider.mock.calls.every((call) => call[0].meta.id === 'tasks-md')).toBe(true);
    const bucket = useTasks.getState().cacheBySource['/repo\0proj'] ?? [];
    const linear = bucket.find((entry) => entry.provider === 'linear');
    const md = bucket.find((entry) => entry.provider === 'tasks-md');
    expect(linear?.tasks[0]?.id).toBe('linear-1');
    expect(md?.tasks[0]?.title).toBe('Alpha revised');
  });

  it('keeps partial TASKS.md data when a stale full load finishes later', async () => {
    let resolveFull: (value: TaskProviderListResult[]) => void = () => {};
    const slowFull = new Promise<TaskProviderListResult[]>((resolve) => {
      resolveFull = resolve;
    });
    listTasksFromProviders.mockImplementationOnce(() => slowFull);
    listTasksFromProvider.mockResolvedValueOnce({
      provider: 'tasks-md',
      tasks: [{ ...mdTask, title: 'Alpha revised' }],
      error: null,
      connect: { kind: 'connected' as const },
    });
    const { useTasks } = await import('@/features/tasks/store');
    const full = useTasks.getState().load('/repo', 'proj', true);
    await useTasks.getState().reloadRepoSensitiveProviders('/repo', 'proj');
    resolveFull([
      {
        provider: 'linear',
        tasks: [linearTask],
        error: null,
        connect: { kind: 'connected' as const },
      },
      {
        provider: 'tasks-md',
        tasks: [mdTask],
        error: null,
        connect: { kind: 'connected' as const },
      },
    ]);
    await full;
    const bucket = useTasks.getState().cacheBySource['/repo\0proj'] ?? [];
    expect(bucket.find((entry) => entry.provider === 'linear')?.tasks[0]?.id).toBe('linear-1');
    expect(bucket.find((entry) => entry.provider === 'tasks-md')?.tasks[0]?.title).toBe('Alpha revised');
  });

  it('dedupes concurrent non-forced loads and allows forced reload', async () => {
    let resolveFull: (value: TaskProviderListResult[]) => void = () => {};
    const slowFull = new Promise<TaskProviderListResult[]>((resolve) => {
      resolveFull = resolve;
    });
    const payload: TaskProviderListResult[] = [
      {
        provider: 'linear',
        tasks: [linearTask],
        error: null,
        connect: { kind: 'connected' as const },
      },
    ];
    listTasksFromProviders.mockImplementation(() => slowFull);
    const { useTasks } = await import('@/features/tasks/store');
    const first = useTasks.getState().load('/repo', 'proj');
    const second = useTasks.getState().load('/repo', 'proj');
    expect(first).toBe(second);
    expect(listTasksFromProviders).toHaveBeenCalledTimes(1);
    resolveFull(payload);
    await first;
    listTasksFromProviders.mockResolvedValueOnce(payload);
    await useTasks.getState().load('/repo', 'proj', true);
    expect(listTasksFromProviders).toHaveBeenCalledTimes(2);
  });

  it('drops disabled providers and reloads within the cache window', async () => {
    listTasksFromProviders
      .mockResolvedValueOnce([
        {
          provider: 'linear',
          tasks: [linearTask],
          error: null,
          connect: { kind: 'connected' as const },
        },
        {
          provider: 'tasks-md',
          tasks: [mdTask],
          error: null,
          connect: { kind: 'connected' as const },
        },
      ])
      .mockResolvedValueOnce([
        {
          provider: 'linear',
          tasks: [linearTask],
          error: null,
          connect: { kind: 'connected' as const },
        },
      ]);
    const { useTasks } = await import('@/features/tasks/store');
    await useTasks.getState().load('/repo', 'proj', true);
    useTasks.getState().loadedAtBySource['/repo\0proj'] = Date.now();
    settingsMock.disabled['tasks-md'] = true;
    await useTasks.getState().onProviderToggle();
    const bucket = useTasks.getState().cacheBySource['/repo\0proj'] ?? [];
    expect(bucket.some((entry) => entry.provider === 'tasks-md')).toBe(false);
    expect(listTasksFromProviders).toHaveBeenCalledTimes(2);
    settingsMock.disabled['tasks-md'] = false;
    await useTasks.getState().onProviderToggle();
    expect(listTasksFromProviders).toHaveBeenCalledTimes(3);
  });
});
