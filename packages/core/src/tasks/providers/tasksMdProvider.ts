import { parseTasksMd, tasksMdRelativePath } from '../tasksMdParser';
import type { TaskProvider, TaskProviderContext } from '../types';

type ReadOutcome =
  | { kind: 'ok'; content: string }
  | { kind: 'missing' }
  | { kind: 'error'; message: string };

async function readTasksFile(ctx: TaskProviderContext): Promise<ReadOutcome> {
  if (!ctx.repoPath || !ctx.readFile) return { kind: 'missing' };
  try {
    const content = await ctx.readFile(ctx.repoPath, tasksMdRelativePath());
    return { kind: 'ok', content };
  } catch (error) {
    const message = (error as { message?: string }).message ?? String(error);
    const lower = message.toLowerCase();
    if (lower.includes('no such file') || lower.includes('not found')) return { kind: 'missing' };
    return { kind: 'error', message };
  }
}

export const tasksMdTaskProvider: TaskProvider = {
  meta: {
    id: 'tasks-md',
    label: 'TASKS.md',
    description: 'Checkbox tasks from TASKS.md in the repository root.',
    capabilities: {
      listProjects: false,
      branchFromTask: true,
      externalUrl: false,
      requiresNetwork: false,
      supportsDoneTasks: true,
      reloadOnRepoChange: true,
    },
    requiresRepoProject: false,
    disconnectedHint: 'Add TASKS.md to the repository root.',
  },
  connect: async (ctx) => {
    const outcome = await readTasksFile(ctx);
    if (outcome.kind === 'ok') return { kind: 'connected' };
    if (outcome.kind === 'error') {
      return { kind: 'error', code: 'provider', message: outcome.message };
    }
    return { kind: 'disconnected', reason: 'not_configured' };
  },
  listMyTasks: async (ctx) => {
    const outcome = await readTasksFile(ctx);
    if (outcome.kind === 'ok') return parseTasksMd(outcome.content);
    if (outcome.kind === 'error') throw new Error(outcome.message);
    return [];
  },
  getTask: async (ctx, idOrKey) => {
    const outcome = await readTasksFile(ctx);
    if (outcome.kind !== 'ok') return null;
    const token = idOrKey.trim().toLowerCase();
    if (!token) return null;
    return (
      parseTasksMd(outcome.content).find(
        (task) => task.id.toLowerCase() === token || task.title.toLowerCase() === token,
      ) ?? null
    );
  },
};
