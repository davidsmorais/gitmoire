import { describe, expect, it, vi } from 'vitest';
import {
  filterTasks,
  listTasksFromProviders,
  registerTaskProvider,
  clearTaskProvidersForTest,
  type Task,
  type TaskProvider,
} from '@darkmagicstudios/core';

describe('task list caching contract', () => {
  it('loads unfiltered tasks once and filters locally', () => {
    const tasks: Task[] = [
      { id: '1', key: null, title: 'Open', status: 'open', url: null, provider: 'x', group: null },
      { id: '2', key: null, title: 'Done', status: 'done', url: null, provider: 'x', group: null },
    ];
    const filteredOpen = filterTasks(tasks, { status: 'open' });
    const filteredSearch = filterTasks(tasks, { search: 'Done' });
    expect(filteredOpen).toHaveLength(1);
    expect(filteredSearch).toHaveLength(1);
    expect(filteredOpen).not.toBe(tasks);
  });

  it('does not refetch when only the search query changes', async () => {
    clearTaskProvidersForTest();
    const listMyTasks = vi.fn(async () => [
      {
        id: 't',
        key: 'ENG-1',
        title: 'Ship',
        status: 'open' as const,
        url: null,
        provider: 'mock',
        group: null,
        labels: ['backend'],
      },
    ]);
    const provider: TaskProvider = {
      meta: {
        id: 'mock',
        label: 'Mock',
        description: '',
        capabilities: {
          listProjects: false,
          branchFromTask: false,
          externalUrl: false,
          requiresNetwork: true,
          supportsDoneTasks: true,
          reloadOnRepoChange: false,
        },
        requiresRepoProject: false,
      },
      connect: async () => ({ kind: 'connected' }),
      listMyTasks,
      getTask: async () => null,
    };
    registerTaskProvider(provider);
    const ctx = { repoPath: '/repo', projectId: 'proj-a' };
    await listTasksFromProviders([provider], ctx, { projectId: 'proj-a' });
    await listTasksFromProviders([provider], ctx, { projectId: 'proj-a' });
    expect(listMyTasks).toHaveBeenCalledTimes(2);
    const batch = await listTasksFromProviders([provider], ctx, { projectId: 'proj-a' });
    const local = filterTasks(batch[0].tasks, { search: 'backend', status: 'open' });
    expect(local).toHaveLength(1);
    expect(listMyTasks).toHaveBeenCalledTimes(3);
    clearTaskProvidersForTest();
  });
});

describe('provider connect isolation', () => {
  it('isolates connect failures per provider', async () => {
    const fail: TaskProvider = {
      meta: {
        id: 'vault',
        label: 'Vault',
        description: '',
        capabilities: {
          listProjects: false,
          branchFromTask: false,
          externalUrl: false,
          requiresNetwork: true,
          supportsDoneTasks: false,
          reloadOnRepoChange: false,
        },
        requiresRepoProject: false,
      },
      connect: async () => {
        throw new Error('keychain locked');
      },
      listMyTasks: async () => [],
      getTask: async () => null,
    };
    const ok: TaskProvider = {
      meta: {
        id: 'ok',
        label: 'Ok',
        description: '',
        capabilities: {
          listProjects: false,
          branchFromTask: false,
          externalUrl: false,
          requiresNetwork: false,
          supportsDoneTasks: true,
          reloadOnRepoChange: true,
        },
        requiresRepoProject: false,
      },
      connect: async () => ({ kind: 'connected' }),
      listMyTasks: async () => [
        {
          id: '1',
          key: null,
          title: 'Local',
          status: 'open',
          url: null,
          provider: 'ok',
          group: null,
        },
      ],
      getTask: async () => null,
    };
    const bucket = await listTasksFromProviders([fail, ok], { repoPath: '/repo', projectId: null });
    expect(bucket[0].error?.code).toBe('unknown');
    expect(bucket[1].tasks).toHaveLength(1);
  });
});
