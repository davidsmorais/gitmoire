import { describe, expect, it } from 'vitest';
import {
  applyBranchTemplate,
  clearTaskProvidersForTest,
  classifyTaskProviderError,
  filterTasks,
  getTaskProvider,
  listTasksFromProviders,
  parseTasksMd,
  registerTaskProvider,
  resolveTaskFromBranchName,
  resolveTaskFromText,
  slugifyTaskTitle,
  taskSlugWithCollisionBase,
  uniquifyBranchName,
  type Task,
  type TaskProvider,
} from '@darkmagicstudios/core';
import { ForgeError } from '@darkmagicstudios/core';

describe('TASKS.md parser', () => {
  it('parses headings, nesting, and checkboxes', () => {
    const parsed = parseTasksMd(`# Ship\n\n- [ ] Alpha\n  - [x] Nested done\n\n\`\`\`\n- [ ] fenced\n\`\`\`\n`);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({ title: 'Alpha', status: 'open', group: 'Ship' });
    expect(parsed[1]).toMatchObject({ title: 'Nested done', status: 'done' });
  });

  it('assigns unique slugs for duplicate titles', () => {
    const parsed = parseTasksMd('- [ ] Same\n- [ ] Same\n');
    expect(parsed[0].id).toBe('same');
    expect(parsed[1].id).toBe('same-2');
  });
});

describe('branch template', () => {
  const task = (partial: Partial<Task>): Task => ({
    id: 'uuid-1',
    key: null,
    title: 'Fix it',
    status: 'open',
    url: null,
    provider: 'tasks-md',
    group: null,
    ...partial,
  });

  it('formats ids and slugs', () => {
    expect(applyBranchTemplate('{id}-{slug}', task({ key: 'ENG-12', title: "Fix graph lanes' overlap!" }))).toBe(
      'ENG-12-fix-graph-lanes-overlap',
    );
    expect(applyBranchTemplate('{id}-{slug}', task({ id: 'alpha', title: '!!!' }))).toBe('alpha-task');
    expect(applyBranchTemplate('{id}-{slug}', task({ id: 'alpha', title: 'Alpha' }))).toBe('alpha');
    expect(applyBranchTemplate('{id}-{slug}', task({ id: 'same-2', title: 'Same' }))).toBe('same-2-same');
  });

  it('rejects ref segments with edge dots', () => {
    expect(applyBranchTemplate('{slug}', task({ id: 'x', title: '.hidden.' }))).toBe('hidden');
    expect(applyBranchTemplate('{slug}', task({ id: 'x', title: '.-foo' }))).toBe('foo');
    expect(applyBranchTemplate('{slug}', task({ id: 'x', title: 'a.lock.' }))).toBe('a-lock');
  });

  it('sanitizes hard titles for git refs', () => {
    const emoji = applyBranchTemplate('{slug}', task({ title: '🚀 ship /v2 · now' }));
    expect(emoji).toMatch(/^[a-z0-9-]+$/);
    expect(applyBranchTemplate('{id}-{slug}', task({ key: 'X', title: 'a'.repeat(400) })).length).toBeLessThanOrEqual(200);
  });

  it('uniquifies existing branch names', () => {
    const names = new Set(['feature']);
    expect(uniquifyBranchName('feature', (name) => names.has(name))).toBe('feature-2');
  });
});

describe('link detection', () => {
  it('prefers explicit branch mapping', () => {
    const resolved = resolveTaskFromBranchName('feature/foo', {
      provider: 'linear',
      taskId: 'issue-1',
      key: 'ENG-1',
      linkedAt: 1,
    });
    expect(resolved?.source).toBe('mapping');
  });

  it('falls back to provider id patterns on the branch name', () => {
    const resolved = resolveTaskFromBranchName('feature/eng-12-fix', null, [
      { id: 'linear', idPattern: /\b([A-Z]+-\d+)\b/gi },
    ]);
    expect(resolved).toMatchObject({ provider: 'linear', key: 'eng-12', source: 'pattern' });
  });

  it('returns null when patterns are ambiguous across providers', () => {
    const providers = [
      { id: 'jira', idPattern: /\b(ENG-\d+)\b/g },
      { id: 'plane', idPattern: /\b(ENG-\d+)\b/g },
    ];
    const resolved = resolveTaskFromText('ENG-12 fix', providers, () => null);
    expect(resolved).toBeNull();
  });
});

describe('task provider registry', () => {
  it('accepts a third provider without changing the panel contract', async () => {
    clearTaskProvidersForTest();
    const fake: TaskProvider = {
      meta: {
        id: 'fake',
        label: 'Fake',
        description: 'test',
        capabilities: {
          listProjects: false,
          branchFromTask: true,
          externalUrl: false,
          requiresNetwork: false,
          supportsDoneTasks: true,
          reloadOnRepoChange: false,
        },
        requiresRepoProject: false,
      },
      connect: async () => ({ kind: 'connected' }),
      listMyTasks: async () => [
        {
          id: '1',
          key: null,
          title: 'Fake task',
          status: 'open',
          url: null,
          provider: 'fake',
          group: null,
        },
      ],
      getTask: async () => null,
    };
    registerTaskProvider(fake);
    const bucket = await listTasksFromProviders([fake], { repoPath: '/repo', projectId: null });
    expect(bucket[0].tasks).toHaveLength(1);
    expect(getTaskProvider('fake')?.meta.label).toBe('Fake');
    clearTaskProvidersForTest();
  });
});

describe('aggregate errors', () => {
  it('classifies auth and keeps other providers successful', async () => {
    const failing: TaskProvider = {
      meta: {
        id: 'fail',
        label: 'Fail',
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
      connect: async () => ({ kind: 'connected' }),
      listMyTasks: async () => {
        throw new ForgeError('auth', 'linear', 401);
      },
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
          reloadOnRepoChange: false,
        },
        requiresRepoProject: false,
      },
      connect: async () => ({ kind: 'connected' }),
      listMyTasks: async () => [
        {
          id: 't',
          key: null,
          title: 'Still here',
          status: 'open',
          url: null,
          provider: 'ok',
          group: null,
        },
      ],
      getTask: async () => null,
    };
    const bucket = await listTasksFromProviders([failing, ok], { repoPath: '/repo', projectId: null });
    expect(bucket[0].error?.code).toBe('auth');
    expect(bucket[1].tasks).toHaveLength(1);
  });

  it('maps filter helper states', () => {
    const tasks: Task[] = [
      { id: '1', key: null, title: 'Open', status: 'open', url: null, provider: 'x', group: null, labels: ['infra'] },
      { id: '2', key: null, title: 'Done', status: 'done', url: null, provider: 'x', group: null },
    ];
    expect(filterTasks(tasks, { status: 'open' })).toHaveLength(1);
    expect(filterTasks(tasks, { search: 'infra' })).toHaveLength(1);
    expect(classifyTaskProviderError(new ForgeError('x', 'linear', 429)).code).toBe('rate_limit');
    expect(classifyTaskProviderError(new Error('request failed: connection refused')).code).toBe('offline');
  });
});

describe('slug helpers', () => {
  it('slugifies accents and empty titles', () => {
    expect(slugifyTaskTitle('Café résumé')).toBe('cafe-resume');
    const seen = new Set<string>();
    expect(taskSlugWithCollisionBase('!!!', seen)).toBe('task');
  });
});
