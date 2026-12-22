import { parseTasksMd, tasksMdRelativePath } from '../tasksMdParser';
import type { TaskProvider, TaskProviderContext } from '../types';

async function readTasksFile(ctx: TaskProviderContext): Promise<string | null> {
  if (!ctx.repoPath || !ctx.readFile) return null;
  try {
    return await ctx.readFile(ctx.repoPath, tasksMdRelativePath());
  } catch {
    return null;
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
    },
  },
  connect: async (ctx) => {
    const content = await readTasksFile(ctx);
    if (content === null) return { kind: 'disconnected', reason: 'not_configured' };
    return { kind: 'connected' };
  },
  listMyTasks: async (ctx) => {
    const content = await readTasksFile(ctx);
    if (content === null) return [];
    return parseTasksMd(content);
  },
  getTask: async (ctx, idOrKey) => {
    const content = await readTasksFile(ctx);
    if (content === null) return null;
    const token = idOrKey.trim().toLowerCase();
    if (!token) return null;
    return (
      parseTasksMd(content).find(
        (task) => task.id.toLowerCase() === token || task.title.toLowerCase() === token,
      ) ?? null
    );
  },
};