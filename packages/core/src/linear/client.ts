import type { HttpClient } from '../ai/types';
import { ForgeError } from '../forge/types';
import { linearPriorityRank, type LinearIssue, type LinearIssueStateType, type LinearProject } from './types';

export const LINEAR_API_URL = 'https://api.linear.app/graphql';
export const LINEAR_KEY_PROVIDER = 'linear';

interface LinearEnvelope<T> {
  data?: T | null;
  errors?: Array<{ message?: string; extensions?: { code?: string } }>;
}

function linearEnvelopeRateLimited(body: string, parsed: LinearEnvelope<unknown> | null): boolean {
  if (parsed?.errors?.some((entry) => entry.extensions?.code === 'RATELIMITED')) return true;
  return body.toUpperCase().includes('RATELIMITED');
}

interface LinearProjectNode {
  id?: string;
  name?: string;
}

interface LinearLabelConnection {
  nodes?: Array<{ name?: string }>;
}

interface LinearIssueNode {
  id?: string;
  identifier?: string;
  title?: string;
  description?: string | null;
  priority?: number;
  url?: string;
  branchName?: string | null;
  updatedAt?: string;
  project?: { id?: string } | null;
  state?: { name?: string; type?: string } | null;
  labels?: LinearLabelConnection | null;
}

function toUnix(iso: string | undefined): number {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0;
}

function normalizeStateType(raw: string | undefined): LinearIssueStateType {
  if (raw === 'backlog' || raw === 'unstarted' || raw === 'started' || raw === 'completed' || raw === 'canceled') return raw;
  return 'unstarted';
}

export function mapLinearIssue(node: LinearIssueNode): LinearIssue | null {
  if (!node.id || !node.identifier || !node.title) return null;
  return {
    id: node.id,
    identifier: node.identifier,
    title: node.title,
    description: (node.description ?? '').trim(),
    priority: typeof node.priority === 'number' ? node.priority : 0,
    url: node.url ?? '',
    branchName: (node.branchName ?? '').trim(),
    stateName: node.state?.name ?? '',
    stateType: normalizeStateType(node.state?.type),
    labels: (node.labels?.nodes ?? []).map((label) => label.name ?? '').filter(Boolean),
    projectId: node.project?.id ?? null,
    updatedAt: toUnix(node.updatedAt),
  };
}

export function sortLinearIssues(issues: LinearIssue[]): LinearIssue[] {
  return [...issues].sort(
    (a, b) => linearPriorityRank(a.priority) - linearPriorityRank(b.priority) || b.updatedAt - a.updatedAt,
  );
}

export async function linearQuery<T>(http: HttpClient, apiKey: string, query: string, variables?: Record<string, unknown>): Promise<T> {
  const key = apiKey.trim();
  if (!key) throw new ForgeError('Add your Linear API key in Settings → Linear first.', 'linear', 401);
  const res = await http({
    url: LINEAR_API_URL,
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: key },
    body: JSON.stringify({ query, variables: variables ?? {} }),
  });
  let parsed: LinearEnvelope<T> | null = null;
  try {
    parsed = JSON.parse(res.body) as LinearEnvelope<T>;
  } catch {
    parsed = null;
  }
  if (res.status === 401 || res.status === 403) {
    throw new ForgeError('Linear rejected the API key — check it in Settings → Linear.', 'linear', res.status);
  }
  if (res.status === 429 || (res.status === 400 && linearEnvelopeRateLimited(res.body, parsed))) {
    throw new ForgeError('Linear rate limit exceeded — wait a moment and refresh.', 'linear', 429);
  }
  if (res.status < 200 || res.status >= 300) {
    throw new ForgeError(`Linear request failed (${res.status})`, 'linear', res.status);
  }
  if (!parsed) throw new ForgeError('Linear returned invalid JSON', 'linear');
  if (parsed.errors?.length) {
    if (parsed.errors.some((entry) => entry.extensions?.code === 'RATELIMITED')) {
      throw new ForgeError('Linear rate limit exceeded — wait a moment and refresh.', 'linear', 429);
    }
    throw new ForgeError(parsed.errors.map((entry) => entry.message ?? 'request failed').filter(Boolean).join('; ') || 'Linear request failed', 'linear');
  }
  if (!parsed.data) throw new ForgeError('Linear returned an unexpected response', 'linear');
  return parsed.data;
}

const ISSUE_SELECTION = `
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

export async function fetchLinearViewerId(http: HttpClient, apiKey: string): Promise<string> {
  const data = await linearQuery<{ viewer: { id?: string } }>(http, apiKey, 'query { viewer { id } }');
  if (!data.viewer.id) throw new ForgeError('Linear returned an unexpected response', 'linear');
  return data.viewer.id;
}

export async function fetchLinearProjects(http: HttpClient, apiKey: string): Promise<LinearProject[]> {
  const data = await linearQuery<{ projects: { nodes?: LinearProjectNode[] } }>(
    http,
    apiKey,
    'query { projects(first: 100) { nodes { id name } } }',
  );
  return (data.projects.nodes ?? [])
    .filter((node) => node.id && node.name)
    .map((node) => ({ id: node.id as string, name: node.name as string }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function fetchAssignedIssues(
  http: HttpClient,
  apiKey: string,
  projectId: string | null,
  includeTerminal = false,
): Promise<LinearIssue[]> {
  const data = projectId
    ? await linearQuery<{ viewer: { assignedIssues: { nodes?: LinearIssueNode[] } } }>(
        http,
        apiKey,
        `query AssignedIssues($projectId: ID!) {
          viewer {
            assignedIssues(first: 50, filter: { project: { id: { eq: $projectId } } }) {
              nodes { ${ISSUE_SELECTION} }
            }
          }
        }`,
        { projectId },
      )
    : await linearQuery<{ viewer: { assignedIssues: { nodes?: LinearIssueNode[] } } }>(
        http,
        apiKey,
        `query AssignedIssues {
          viewer {
            assignedIssues(first: 50) {
              nodes { ${ISSUE_SELECTION} }
            }
          }
        }`,
      );
  const mapped = (data.viewer.assignedIssues.nodes ?? [])
    .map(mapLinearIssue)
    .filter((issue): issue is LinearIssue => issue !== null);
  if (includeTerminal) return mapped;
  return mapped.filter((issue) => issue.stateType !== 'completed' && issue.stateType !== 'canceled');
}

export async function fetchLinearMyIssues(http: HttpClient, apiKey: string, projectId: string | null): Promise<LinearIssue[]> {
  try {
    return sortLinearIssues(await fetchAssignedIssues(http, apiKey, projectId, false));
  } catch (error) {
    if (!projectId) throw error;
    const all = await fetchAssignedIssues(http, apiKey, null, false);
    return sortLinearIssues(all.filter((issue) => issue.projectId === projectId));
  }
}

export async function fetchLinearMyIssuesForTasks(
  http: HttpClient,
  apiKey: string,
  projectId: string | null,
): Promise<LinearIssue[]> {
  if (!projectId) return [];
  return sortLinearIssues(await fetchAssignedIssues(http, apiKey, projectId, true));
}
