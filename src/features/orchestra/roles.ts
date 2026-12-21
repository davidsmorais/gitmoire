export type RoleId = 'orchestrator' | 'planner' | 'developer' | 'reviewer' | 'fixer';

export interface RoleChoice {
  agent: string;
  model: string;
}

export type OrchestraRoles = Record<RoleId, RoleChoice>;

export const ROLE_IDS: readonly RoleId[] = [
  'orchestrator',
  'planner',
  'developer',
  'reviewer',
  'fixer',
];

export const ROLE_META: Record<RoleId, { label: string; hint: string }> = {
  orchestrator: {
    label: 'Orchestrator',
    hint: 'Runs the session: questions you, decides the split, spawns and supervises the other agents.',
  },
  planner: {
    label: 'Planner',
    hint: 'Draws the battleplan when the orchestrator delegates it.',
  },
  developer: {
    label: 'Worker',
    hint: 'Feature developer: implements each battleplan task in its own worktree.',
  },
  reviewer: {
    label: 'Reviewer',
    hint: 'Reviews the finished branches and reports what must change.',
  },
  fixer: {
    label: 'Fixer',
    hint: 'Fixes what the review found, then hands the branch back to the reviewer.',
  },
};

export const DEFAULT_ROLES: OrchestraRoles = {
  orchestrator: { agent: '', model: '' },
  planner: { agent: '', model: '' },
  developer: { agent: '', model: '' },
  reviewer: { agent: '', model: '' },
  fixer: { agent: '', model: '' },
};

interface ModelSpec {
  flag: string;
  accepts?: (model: string, version?: string | null) => boolean;
}

const majorVersion = (version?: string | null): number | null => {
  const match = /(\d+)\.\d+/.exec(version ?? '');
  return match ? Number(match[1]) : null;
};

const OTHER_VENDOR = /^(gpt|o\d|codex|gemini)/i;
const ANTHROPIC = /^(claude|opus|sonnet|haiku)/i;

const MODEL_SPEC: Record<string, ModelSpec> = {
  claude: { flag: '--model', accepts: (model) => !OTHER_VENDOR.test(model) },
  codex: { flag: '--model', accepts: (model) => !ANTHROPIC.test(model) && !/^gemini/i.test(model) },
  gemini: { flag: '-m', accepts: (model) => !ANTHROPIC.test(model) && !/^(gpt|o\d|codex)/i.test(model) },
  opencode: {
    flag: '--model',
    accepts: (model, version) => model.includes('/') && (majorVersion(version) ?? 1) < 2,
  },
  cursor: { flag: '--model' },
  antigravity: { flag: '--model' },
  vibe: { flag: '--model' },
};

const MODEL_SUGGESTIONS: Record<string, string[]> = {
  claude: ['opus', 'sonnet', 'haiku', 'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
};

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/@\-[\]]{0,99}$/;

export function supportsModel(agentId: string): boolean {
  return agentId in MODEL_SPEC;
}

export function modelSuggestions(agentId: string): string[] {
  return MODEL_SUGGESTIONS[agentId] ?? [];
}

export function sanitizeModel(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return MODEL_PATTERN.test(trimmed) ? trimmed : '';
}

export function modelArgs(
  agentId: string,
  model: string | null | undefined,
  version?: string | null,
): string[] {
  const spec = MODEL_SPEC[agentId];
  const clean = sanitizeModel(model);
  if (!spec || !clean) return [];
  if (spec.accepts && !spec.accepts(clean, version)) return [];
  return [spec.flag, clean];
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
    orchestrator: sanitizeChoice(rec.orchestrator),
    planner: sanitizeChoice(rec.planner),
    developer: sanitizeChoice(rec.developer),
    reviewer: sanitizeChoice(rec.reviewer),
    fixer: sanitizeChoice(rec.fixer),
  };
}

export function isRoleId(value: unknown): value is RoleId {
  return ROLE_IDS.includes(value as RoleId);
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
