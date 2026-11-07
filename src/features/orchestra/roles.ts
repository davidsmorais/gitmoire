export type RoleId = 'planner' | 'developer' | 'reviewer';

export interface RoleChoice {
  agent: string;
  model: string;
}

export type OrchestraRoles = Record<RoleId, RoleChoice>;

export const ROLE_IDS: readonly RoleId[] = ['planner', 'developer', 'reviewer'];

export const ROLE_META: Record<RoleId, { label: string; hint: string }> = {
  planner: {
    label: 'Planner',
    hint: 'The orchestrator: questions you, draws the battleplan, supervises.',
  },
  developer: {
    label: 'Feature developer',
    hint: 'Implements each battleplan task in its own worktree.',
  },
  reviewer: {
    label: 'Reviewer',
    hint: 'Reviews the finished branches before you merge.',
  },
};

export const DEFAULT_ROLES: OrchestraRoles = {
  planner: { agent: '', model: '' },
  developer: { agent: '', model: '' },
  reviewer: { agent: '', model: '' },
};

const MODEL_FLAG: Record<string, string> = {
  claude: '--model',
  codex: '--model',
  gemini: '--model',
  opencode: '--model',
  cursor: '--model',
  antigravity: '--model',
};

const MODEL_SUGGESTIONS: Record<string, string[]> = {
  claude: ['opus', 'sonnet', 'haiku', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
};

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@\-[\]]{0,99}$/;

export function supportsModel(agentId: string): boolean {
  return agentId in MODEL_FLAG;
}

export function modelSuggestions(agentId: string): string[] {
  return MODEL_SUGGESTIONS[agentId] ?? [];
}

export function sanitizeModel(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return MODEL_PATTERN.test(trimmed) ? trimmed : '';
}

export function modelArgs(agentId: string, model: string | null | undefined): string[] {
  const flag = MODEL_FLAG[agentId];
  const clean = sanitizeModel(model);
  if (!flag || !clean) return [];
  return [flag, clean];
}

function sanitizeChoice(value: unknown): RoleChoice {
  if (!value || typeof value !== 'object') return { agent: '', model: '' };
  const rec = value as Record<string, unknown>;
  const agent = typeof rec.agent === 'string' && /^[a-z0-9-]{0,32}$/.test(rec.agent) ? rec.agent : '';
  return { agent, model: sanitizeModel(rec.model) };
}

export function sanitizeRoles(value: unknown): OrchestraRoles {
  const rec = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    planner: sanitizeChoice(rec.planner),
    developer: sanitizeChoice(rec.developer),
    reviewer: sanitizeChoice(rec.reviewer),
  };
}

export function isRoleId(value: unknown): value is RoleId {
  return value === 'planner' || value === 'developer' || value === 'reviewer';
}

/** An explicit agent or model on a task/start wins; a model never leaks onto a different agent. */
export function resolveChoice(
  role: RoleChoice,
  override?: { agent?: string | null; model?: string | null },
): RoleChoice {
  const agent = override?.agent || role.agent;
  const switched = !!override?.agent && override.agent !== role.agent;
  const model = override?.model || (switched ? '' : role.model);
  return { agent, model };
}
