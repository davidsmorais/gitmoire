import type { RoleId } from './roles';

export type OrchestraKind =
  | 'start'
  | 'plan'
  | 'plan-decision'
  | 'done'
  | 'waiting'
  | 'blocked'
  | 'info';

export interface OrchestraMessage {
  id: string;
  ts: number;
  run: string;
  from: string;
  to: string;
  kind: OrchestraKind;
  text: string;
  wake: boolean;
  data: unknown;
}

export interface OrchestraSend {
  run: string;
  from: string;
  to: string;
  kind: OrchestraKind;
  text?: string;
  wake?: boolean;
  data?: unknown;
}

export interface OrchestraSkillStatus {
  installed: boolean;
  path: string;
}

export type OpenCodePluginStatus = OrchestraSkillStatus;

export interface PlanTask {
  id: string;
  title: string;
  prompt: string;
  agent?: string | null;
  model?: string | null;
  branch?: string | null;
  isolated: boolean;
  dependsOn: string[];
}

export interface Plan {
  summary: string;
  tasks: PlanTask[];
}

export interface OrchestraIssueRef {
  source: string;
  label: string;
  title: string;
  url: string;
}

export type AgentRunState = 'running' | 'done' | 'waiting' | 'blocked' | 'exited';

export interface StartSpec {
  name: string;
  prompt: string;
  agent?: string | null;
  model?: string | null;
  role?: RoleId | null;
  worktree?: string | null;
  repo: string;
}
