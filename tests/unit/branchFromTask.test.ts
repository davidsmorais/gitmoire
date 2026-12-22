import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@darkmagicstudios/core';

const eventsHolder = vi.hoisted(() => ({ events: [] as string[] }));
const branches = vi.hoisted(() => vi.fn(async () => [{ name: 'main', isHead: true }]));
const createBranch = vi.hoisted(() => vi.fn(async () => undefined));
const checkout = vi.hoisted(() => vi.fn(async () => undefined));
const notifyLinearWorkStarted = vi.hoisted(() => vi.fn());
const tracked = vi.hoisted(() =>
  vi.fn(async (opts: { kind?: string; label?: string; action: () => Promise<unknown> }) => {
    if (opts.kind === 'checkout') {
      eventsHolder.events.push('checkout');
      throw new Error('checkout failed');
    }
    await opts.action();
  }),
);

vi.mock('@/core/ipc', () => ({
  isTauri: () => true,
  ipc: {
    branches,
    createBranch,
    checkout,
  },
}));

vi.mock('@/features/history/undoStore', () => ({
  useUndo: { getState: () => ({ tracked }) },
}));

vi.mock('@/features/repository/store', () => ({
  useRepo: {
    getState: () => ({
      repo: { path: '/repo', mainPath: '/repo-main', headOid: 'abc' },
    }),
  },
}));

const settingsState = vi.hoisted(() => ({
  taskBranchTemplate: '{id}-{slug}',
  setTaskBranchFor: vi.fn(),
}));

vi.mock('@/features/settings/store', () => ({
  useSettings: { getState: () => settingsState },
  DEFAULT_TASK_BRANCH_TEMPLATE: '{id}-{slug}',
}));

vi.mock('@/features/linear/writebackActions', () => ({
  notifyLinearWorkStarted,
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn() },
}));

const linearTask: Task = {
  id: 'issue-uuid',
  key: 'ENG-7',
  title: 'Fix auth',
  status: 'open',
  url: 'https://linear.app/x/ENG-7',
  provider: 'linear',
  group: 'App',
  stateType: 'unstarted',
  priority: 0,
  labels: [],
};

describe('createBranchFromTask', () => {
  beforeEach(() => {
    eventsHolder.events = [];
    branches.mockClear();
    createBranch.mockClear();
    checkout.mockClear();
    notifyLinearWorkStarted.mockClear();
    tracked.mockImplementation(async (opts) => {
      if (opts.kind === 'checkout') {
        eventsHolder.events.push('checkout');
        throw new Error('checkout failed');
      }
      await opts.action();
    });
    settingsState.setTaskBranchFor.mockClear();
    vi.resetModules();
  });

  it('writebacks to Linear without the legacy useLinear issues store', async () => {
    tracked.mockImplementation(async (opts) => {
      await opts.action();
    });
    const { createBranchFromTask } = await import('@/features/tasks/branchActions');
    await createBranchFromTask(linearTask);
    expect(settingsState.setTaskBranchFor).toHaveBeenCalled();
    expect(notifyLinearWorkStarted).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'issue-uuid', identifier: 'ENG-7' }),
      '/repo-main',
      expect.any(String),
    );
  });

  it('records the branch link before checkout and keeps it when checkout fails', async () => {
    settingsState.setTaskBranchFor.mockImplementation(() => {
      eventsHolder.events.push('link');
    });
    const { createBranchFromTask } = await import('@/features/tasks/branchActions');
    await expect(createBranchFromTask(linearTask)).rejects.toThrow('checkout failed');
    expect(eventsHolder.events).toEqual(['link', 'checkout']);
    expect(settingsState.setTaskBranchFor).toHaveBeenCalledTimes(1);
  });
});
