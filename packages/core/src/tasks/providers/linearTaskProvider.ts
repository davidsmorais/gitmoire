import {
  LINEAR_KEY_PROVIDER,
  fetchLinearMyIssues,
  fetchLinearProjects,
  linearQuery,
  mapLinearIssue,
  sortLinearIssues,
} from '../../linear/client';
import type { LinearIssue } from '../../linear/types';
import type { Task, TaskProvider } from '../types';

const ISSUE_BY_ID = `
  id
  identifier
  title
  description
  priority
  url
  branchName
  updatedAt
  project { id }
  state { name type }
  labels { nodes { name } }
`;

function linearToTask(issue: LinearIssue): Task {
  const status =
    issue.stateType === 'completed' || issue.stateType === 'canceled'
      ? 'done'
      : issue.stateType === 'started'
        ? 'open'
        : 'open';
  return {
    id: issue.id,
    key: issue.identifier,
    title: issue.title,
    status,
    url: issue.url || null,
    provider: 'linear',
    group: issue.projectId,
    description: issue.description,
  };
}

export const linearTaskProvider: TaskProvider = {
  meta: {
    id: 'linear',
    label: 'Linear',
    description: 'Issues assigned to you in Linear.',
    capabilities: {
      listProjects: true,
      branchFromTask: true,
      externalUrl: true,
      requiresNetwork: true,
    },
  },
  idPattern: /\b([A-Z][A-Z0-9]+-\d+)\b/g,
  connect: async (ctx) => {
    if (!ctx.getApiKey) return { kind: 'disconnected', reason: 'not_configured' };
    const key = await ctx.getApiKey(LINEAR_KEY_PROVIDER);
    if (!key?.trim()) return { kind: 'disconnected', reason: 'not_configured' };
    return { kind: 'connected' };
  },
  listProjects: async (ctx) => {
    const key = await ctx.getApiKey?.(LINEAR_KEY_PROVIDER);
    if (!key?.trim() || !ctx.httpRequest) return [];
    return fetchLinearProjects((request) => ctx.httpRequest!(request), key);
  },
  listMyTasks: async (ctx, query) => {
    const key = await ctx.getApiKey?.(LINEAR_KEY_PROVIDER);
    if (!key?.trim() || !ctx.httpRequest) return [];
    const http = (request: Parameters<NonNullable<typeof ctx.httpRequest>>[0]) => ctx.httpRequest!(request);
    const projectId = query?.projectId ?? ctx.projectId ?? null;
    const issues = await fetchLinearMyIssues(http, key, projectId);
    const projects = await fetchLinearProjects(http, key);
    const projectName = new Map(projects.map((project) => [project.id, project.name]));
    return sortLinearIssues(issues).map((issue) => {
      const task = linearToTask(issue);
      if (issue.projectId && projectName.has(issue.projectId)) {
        task.group = projectName.get(issue.projectId) ?? task.group;
      }
      return task;
    });
  },
  getTask: async (ctx, idOrKey) => {
    const key = await ctx.getApiKey?.(LINEAR_KEY_PROVIDER);
    if (!key?.trim() || !ctx.httpRequest) return null;
    const token = idOrKey.trim();
    if (!token) return null;
    const http = (request: Parameters<NonNullable<typeof ctx.httpRequest>>[0]) => ctx.httpRequest!(request);
    if (/^[0-9a-f-]{36}$/i.test(token)) {
      try {
        const data = await linearQuery<{ issue: unknown }>(
          http,
          key,
          `query Issue($id: String!) { issue(id: $id) { ${ISSUE_BY_ID} } }`,
          { id: token },
        );
        const mapped = mapLinearIssue(data.issue as Parameters<typeof mapLinearIssue>[0]);
        if (mapped) return linearToTask(mapped);
      } catch {
        /* fall through */
      }
    }
    const issues = await fetchLinearMyIssues(http, key, null);
    const match = issues.find((issue) => issue.id === token || issue.identifier.toLowerCase() === token.toLowerCase());
    return match ? linearToTask(match) : null;
  },
};