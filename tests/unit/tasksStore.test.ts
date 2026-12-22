import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_TASK_PROVIDER_RESULTS, listTaskProviders } from '@darkmagicstudios/core';

const listTasksFromProviders = vi.hoisted(() => vi.fn());

vi.mock('@darkmagicstudios/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@darkmagicstudios/core')>();
  return {
    ...actual,
    listTasksFromProviders,
    listTaskProviders: () => actual.listTaskProviders(),
  };
});

vi.mock('@/core/ipc', () => ({
  isTauri: () => true,
  ipc: {
    pathsExist: async () => [false],
    readFile: async () => '',
    httpRequest: async () => ({ status: 200, body: '{}' }),
    aiKeyGet: async () => null,
  },
}));

vi.mock('@/features/settings/store', () => ({
  useSettings: {
    getState: () => ({
      isTaskProviderDisabled: () => false,
      taskProviderToggleEpoch: 0,
    }),
  },
}));

describe('tasks store cache', () => {
  beforeEach(async () => {
    listTasksFromProviders.mockReset();
    const { useTasks } = await import('@/features/tasks/store');
    useTasks.getState().reset();
  });

  it('uses a stable empty constant for uncached source keys', async () => {
    const { useTasks } = await import('@/features/tasks/store');
    const pick = () => useTasks.getState().cacheBySource['missing'] ?? EMPTY_TASK_PROVIDER_RESULTS;
    expect(pick()).toBe(EMPTY_TASK_PROVIDER_RESULTS);
    expect(pick()).toBe(EMPTY_TASK_PROVIDER_RESULTS);
  });

  it('ignores stale responses when a newer load starts', async () => {
    let resolveSlow: (value: never[]) => void = () => {};
    const slow = new Promise<never[]>((resolve) => {
      resolveSlow = resolve;
    });
    listTasksFromProviders
      .mockImplementationOnce(() => slow)
      .mockResolvedValueOnce([
        {
          provider: listTaskProviders()[0]?.meta.id ?? 'linear',
          tasks: [],
          error: null,
          connect: { kind: 'connected' as const },
        },
      ]);
    const { useTasks } = await import('@/features/tasks/store');
    const first = useTasks.getState().load('/repo', 'proj', true);
    const second = useTasks.getState().load('/repo', 'proj', true);
    resolveSlow([]);
    await first;
    await second;
    const key = '/repo\0proj';
    expect(useTasks.getState().loadGenerationBySource[key]).toBe(2);
  });
});
