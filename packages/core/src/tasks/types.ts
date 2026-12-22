export type TaskStatus = 'open' | 'done' | 'unknown';

export type TaskProviderId = string;

export interface Task {
  id: string;
  key: string | null;
  title: string;
  status: TaskStatus;
  url: string | null;
  provider: TaskProviderId;
  group: string | null;
  description?: string;
  priority?: number;
  labels?: string[];
  stateName?: string;
  branchName?: string;
  projectId?: string | null;
  stateType?: string;
}

export interface TaskListQuery {
  projectId?: string | null;
  search?: string;
  status?: 'all' | 'open' | 'done';
}

export type TaskConnectState =
  | { kind: 'connected' }
  | { kind: 'disconnected'; reason: 'not_configured' | 'disabled' }
  | { kind: 'error'; code: TaskProviderErrorCode; message: string };

export type TaskProviderErrorCode =
  | 'auth'
  | 'rate_limit'
  | 'offline'
  | 'not_found'
  | 'provider'
  | 'unknown';

export interface TaskProviderCapabilities {
  listProjects: boolean;
  branchFromTask: boolean;
  externalUrl: boolean;
  requiresNetwork: boolean;
  supportsDoneTasks: boolean;
  reloadOnRepoChange: boolean;
}

export interface TaskProviderMeta {
  id: TaskProviderId;
  label: string;
  description: string;
  capabilities: TaskProviderCapabilities;
  requiresRepoProject: boolean;
  disconnectedHint?: string;
  doneFilterEmptyHint?: string;
  opensSettingsOnDisconnected?: boolean;
}

export interface TaskProviderProject {
  id: string;
  name: string;
}

export interface TaskProviderContext {
  repoPath: string | null;
  projectId: string | null;
  readFile?: (repoPath: string, relativePath: string) => Promise<string>;
  httpRequest?: (request: {
    url: string;
    method: string;
    headers?: Record<string, string>;
    body?: string;
  }) => Promise<{ status: number; body: string }>;
  getApiKey?: (providerId: string) => Promise<string | null>;
}

export interface TaskProvider {
  meta: TaskProviderMeta;
  idPattern?: RegExp;
  connect: (ctx: TaskProviderContext) => Promise<TaskConnectState>;
  listProjects?: (ctx: TaskProviderContext) => Promise<TaskProviderProject[]>;
  listMyTasks: (ctx: TaskProviderContext, query?: TaskListQuery) => Promise<Task[]>;
  getTask: (ctx: TaskProviderContext, idOrKey: string) => Promise<Task | null>;
}

export interface TaskProviderListResult {
  provider: TaskProviderId;
  tasks: Task[];
  error: { code: TaskProviderErrorCode; message: string } | null;
  connect: TaskConnectState;
}

export interface TaskBranchMapping {
  provider: string;
  taskId: string;
  key: string | null;
  linkedAt: number;
}

export const EMPTY_TASK_PROVIDER_RESULTS: TaskProviderListResult[] = [];
