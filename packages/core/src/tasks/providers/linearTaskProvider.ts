import {
  LINEAR_KEY_PROVIDER,
  fetchLinearMyIssuesForTasks,
  fetchLinearProjects,
  linearQuery,
  mapLinearIssue,
} from '../../linear/client';
import { linearIssueToTask } from '../linearTask';
import type { TaskProvider } from '../types';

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
      supportsDoneTasks: true,
      reloadOnRepoChange: false,
    },
    requiresRepoProject: true,
    disconnectedHint: 'Connect Linear in Settings → Issues.',
    disconnectedHints: {
      missing_credentials: 'Connect Linear in Settings → Issues.',
      missing_project: 'Map a Linear project for this repository in Settings → Issues.',
    },
    doneFilterEmptyHint: 'No completed issues in this project.',
    opensSettingsOnDisconnected: true,
  },
  idPattern: /\b([A-Z][A-Z0-9]+-\d+)\b/g,
  connect: async (ctx) => {
    if (!ctx.projectId) return { kind: 'disconnected', reason: 'missing_project' };
    if (!ctx.getApiKey) return { kind: 'disconnected', reason: 'missing_credentials' };
    const key = await ctx.getApiKey(LINEAR_KEY_PROVIDER);
    if (!key?.trim()) return { kind: 'disconnected', reason: 'missing_credentials' };
    return { kind: 'connected' };
  },
  listProjects: async (ctx) => {
    const key = await ctx.getApiKey?.(LINEAR_KEY_PROVIDER);
    if (!key?.trim() || !ctx.httpRequest) return [];
    return fetchLinearProjects((request) => ctx.httpRequest!(request), key);
  },
  listMyTasks: async (ctx) => {
    const key = await ctx.getApiKey?.(LINEAR_KEY_PROVIDER);
    if (!key?.trim() || !ctx.httpRequest) return [];
    const http = (request: Parameters<NonNullable<typeof ctx.httpRequest>>[0]) => ctx.httpRequest!(request);
    const projectId = ctx.projectId ?? null;
    const issues = await fetchLinearMyIssuesForTasks(http, key, projectId);
    const projects = await fetchLinearProjects(http, key);
    const projectName = new Map(projects.map((project) => [project.id, project.name]));
    return issues.map((issue) => {
      const group = issue.projectId && projectName.has(issue.projectId) ? projectName.get(issue.projectId)! : issue.projectId;
      return linearIssueToTask(issue, group ?? null);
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
        if (mapped) return linearIssueToTask(mapped, mapped.projectId);
      } catch {
        return null;
      }
    }
    const issues = await fetchLinearMyIssuesForTasks(http, key, ctx.projectId ?? null);
    const match = issues.find((issue) => issue.id === token || issue.identifier.toLowerCase() === token.toLowerCase());
    return match ? linearIssueToTask(match, match.projectId) : null;
  },
};
