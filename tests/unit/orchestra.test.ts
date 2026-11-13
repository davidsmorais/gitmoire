import { describe, expect, it } from 'vitest';
import {
  agentEnv,
  buildOrchestratorBrief,
  buildStartBrief,
  buildWorkerBrief,
  composeOrchestratorTask,
  formatInjection,
  isCallsign,
  parsePlan,
  parseStartSpec,
  slugify,
  workerBranch,
} from '@/features/orchestra/prompts';
import { filterModels, mergeModels } from '@/features/orchestra/cliModels';
import { statusKey, useOrchestra } from '@/features/orchestra/store';
import { launchWithPrompt } from '@/features/agents/agentLaunch';
import { DEFAULT_ROLES, ROLE_IDS, isRoleId, modelArgs, resolveChoice, sanitizeModel, sanitizeRoles, supportsModel } from '@/features/orchestra/roles';
import type { OrchestraMessage } from '@/features/orchestra/types';

const task = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Task ${id}`,
  prompt: `do ${id}`,
  ...extra,
});

describe('parsePlan', () => {
  it('accepts a minimal plan and applies defaults', () => {
    const plan = parsePlan({ summary: 's', tasks: [task('api')] });
    expect(plan?.tasks[0]).toMatchObject({ id: 'api', isolated: true, dependsOn: [], agent: null, branch: null });
  });

  it('rejects empty, reserved and malformed tasks', () => {
    expect(parsePlan(null)).toBeNull();
    expect(parsePlan({ tasks: [] })).toBeNull();
    expect(parsePlan({ tasks: [task('orchestrator')] })).toBeNull();
    expect(parsePlan({ tasks: [task('planner')] })).toBeNull();
    expect(parsePlan({ tasks: [task('reviewer')] })).toBeNull();
    expect(parsePlan({ tasks: [task('fixer')] })).toBeNull();
    expect(parsePlan({ tasks: [task('Bad Id')] })).toBeNull();
    expect(parsePlan({ tasks: [{ id: 'x', prompt: '   ' }] })).toBeNull();
  });

  it('keeps isolation off only when explicitly false', () => {
    const plan = parsePlan({ tasks: [task('a', { isolated: false }), task('b')] });
    expect(plan?.tasks.map((t) => t.isolated)).toEqual([false, true]);
  });
});

describe('start specs', () => {
  const base = (data: unknown): OrchestraMessage => ({
    id: '1',
    ts: 0,
    run: 'r',
    from: 'cli',
    to: 'gitmoire',
    kind: 'start',
    text: '',
    wake: false,
    data,
  });

  it('parses a valid start message', () => {
    expect(parseStartSpec(base({ name: 'api', prompt: 'go', repo: '/r', worktree: 'feat/x' }))).toMatchObject({
      name: 'api',
      worktree: 'feat/x',
    });
  });

  it('accepts the fixer and orchestrator roles and drops unknown ones', () => {
    expect(parseStartSpec(base({ name: 'fixer-api', prompt: 'go', repo: '/r', role: 'fixer' }))?.role).toBe('fixer');
    expect(parseStartSpec(base({ name: 'orchestrator', prompt: 'go', repo: '/r', role: 'orchestrator' }))?.role).toBe(
      'orchestrator',
    );
    expect(parseStartSpec(base({ name: 'api', prompt: 'go', repo: '/r', role: 'boss' }))?.role).toBeNull();
  });

  it('rejects missing prompt, repo or bad names', () => {
    expect(parseStartSpec(base({ name: 'api', prompt: '', repo: '/r' }))).toBeNull();
    expect(parseStartSpec(base({ name: 'api', prompt: 'go' }))).toBeNull();
    expect(parseStartSpec(base({ name: 'Bad', prompt: 'go', repo: '/r' }))).toBeNull();
  });
});

describe('helpers', () => {
  it('slugifies and validates callsigns', () => {
    expect(slugify('Fix the API!')).toBe('fix-the-api');
    expect(isCallsign('api-2')).toBe(true);
    expect(isCallsign('-x')).toBe(false);
  });

  it('derives worker branches', () => {
    expect(workerBranch('abc', { id: 'api', branch: null })).toBe('agent/abc-api');
    expect(workerBranch('abc', { id: 'api', branch: 'feat/export' })).toBe('feat/export');
  });

  it('builds the environment agents receive', () => {
    expect(agentEnv({ callsign: 'api', run: 'r1', repo: '/repo' })).toEqual({
      GITMOIRE_AGENT: 'api',
      GITMOIRE_RUN: 'r1',
      GITMOIRE_REPO: '/repo',
    });
  });

  it('formats terminal injections on one line', () => {
    expect(formatInjection({ from: 'api', kind: 'done', text: 'all\ngreen' })).toBe(
      '[gitmoire] api reports DONE: all green',
    );
    expect(formatInjection({ from: 'ui', kind: 'waiting', text: '' })).toBe(
      '[gitmoire] ui is waiting for the user',
    );
  });

  it('composes the issue text with the user instructions', () => {
    expect(composeOrchestratorTask(null, '  ship it  ')).toBe('ship it');
    expect(composeOrchestratorTask('issue text', '   ')).toBe('issue text');
    const combined = composeOrchestratorTask('issue text', 'only touch the graph');
    expect(combined.startsWith('issue text')).toBe(true);
    expect(combined).toContain('## Additional instructions from the user');
    expect(combined.endsWith('only touch the graph')).toBe(true);
  });
});

describe('briefs', () => {
  it('orchestrator brief carries the task, run and protocol', () => {
    const brief = buildOrchestratorBrief({ task: 'ENG-1', run: 'r1', repoPath: '/repo' });
    expect(brief).toContain('ENG-1');
    expect(brief).toContain('gitmoire agent plan battleplan.json');
    expect(brief).toContain('Linear');
  });

  it('carries the delivered issue and the user instructions', () => {
    const brief = buildOrchestratorBrief({
      task: composeOrchestratorTask('Work on Linear ENG-7: Fix lanes', 'Keep the graph stable.'),
      run: 'r1',
      repoPath: '/repo',
      issue: {
        source: 'Linear',
        label: 'ENG-7',
        title: 'Fix lanes',
        url: 'https://linear.app/x/issue/ENG-7',
      },
    });
    expect(brief).toContain('Linear ENG-7: Fix lanes');
    expect(brief).toContain('https://linear.app/x/issue/ENG-7');
    expect(brief).toContain('Keep the graph stable.');
    expect(brief).not.toContain('fetch the issue yourself');
  });

  it('worker brief lists teammates, dependencies and its branch', () => {
    const plan = parsePlan({
      summary: 'split in two',
      tasks: [task('api'), task('ui', { dependsOn: ['api'] })],
    })!;
    const brief = buildWorkerBrief({ task: plan.tasks[1], plan, run: 'r1', repoPath: '/repo', branch: 'agent/r1-ui' });
    expect(brief).toContain('`api`');
    expect(brief).toContain('gitmoire agent wait --for api');
    expect(brief).toContain('agent/r1-ui');
    expect(brief).toContain('--to orchestrator --status done');
  });

  it('lets the orchestrator delegate the plan and close the review loop', () => {
    const brief = buildOrchestratorBrief({ task: 'ship it', run: 'r1', repoPath: '/repo' });
    expect(brief).toContain('--name planner --role planner');
    expect(brief).toContain('wait --for planner');
    expect(brief).toContain('--name reviewer --role reviewer');
    expect(brief).toContain('--name fixer-<task> --role fixer --worktree <branch>');
    expect(brief).toContain('Three rounds maximum');
  });

  it('tells a spawned agent to stay in the worktree it was given', () => {
    const spec = parseStartSpec({
      id: '2',
      ts: 0,
      run: 'r',
      from: 'orchestrator',
      to: 'gitmoire',
      kind: 'start',
      text: '',
      wake: false,
      data: { name: 'fixer-api', prompt: 'fix it', repo: '/repo', worktree: 'feat/api' },
    })!;
    const brief = buildStartBrief(spec, 'r1');
    expect(brief).toContain('feat/api');
    expect(brief).toContain('never switch branches');
  });
});

describe('orchestra store', () => {
  it('records each message once and tracks statuses', () => {
    const message: OrchestraMessage = {
      id: 'dup-1',
      ts: 0,
      run: 'r',
      from: 'a',
      to: 'orchestrator',
      kind: 'done',
      text: '',
      wake: false,
      data: null,
    };
    expect(useOrchestra.getState().record(message)).toBe(true);
    expect(useOrchestra.getState().record(message)).toBe(false);
    useOrchestra.getState().setStatus('r', 'a', 'done', 'ok');
    expect(useOrchestra.getState().statuses[statusKey('r', 'a')]?.state).toBe('done');
  });
});

describe('agentLaunch', () => {
  it('passes the initial prompt as a positional arg for the Cursor CLI', () => {
    const prompt = 'refactor the auth module';
    expect(launchWithPrompt('cursor', 'sonnet-4.5', null, prompt)).toEqual({
      args: ['--model', 'sonnet-4.5', prompt],
    });
    expect(launchWithPrompt('claude', 'opus', null, prompt)).toEqual({
      args: ['--model', 'opus'],
      initialPrompt: `${prompt}\r`,
    });
  });
});

describe('roles', () => {
  it('passes --model only for CLIs that support it', () => {
    expect(modelArgs('claude', 'opus')).toEqual(['--model', 'opus']);
    expect(modelArgs('antigravity', 'x')).toEqual(['--model', 'x']);
    expect(modelArgs('unknown-cli', 'x')).toEqual([]);
    expect(modelArgs('claude', '')).toEqual([]);
    expect(supportsModel('codex')).toBe(true);
    expect(supportsModel('antigravity')).toBe(true);
    expect(supportsModel('unknown-cli')).toBe(false);
  });

  it('maps each CLI to its own model flag and drops models it cannot take', () => {
    expect(modelArgs('claude', 'sonnet')).toEqual(['--model', 'sonnet']);
    expect(modelArgs('claude', 'gpt-5')).toEqual([]);
    expect(modelArgs('codex', 'gpt-5.5')).toEqual(['--model', 'gpt-5.5']);
    expect(modelArgs('codex', 'sonnet')).toEqual([]);
    expect(modelArgs('gemini', 'gemini-2.5-pro')).toEqual(['-m', 'gemini-2.5-pro']);
    expect(modelArgs('gemini', 'opus')).toEqual([]);
    expect(modelArgs('cursor', 'sonnet-4.5')).toEqual(['--model', 'sonnet-4.5']);
  });

  it('only gives OpenCode a provider/model it can parse, never a bare alias', () => {
    expect(modelArgs('opencode', 'sonnet')).toEqual([]);
    expect(modelArgs('opencode', 'opencode-go/glm-5.2', 'opencode 1.4.0')).toEqual([
      '--model',
      'opencode-go/glm-5.2',
    ]);
    expect(modelArgs('opencode', 'opencode-go/glm-5.2', 'v2.2.5')).toEqual([]);
  });

  it('keeps an explicit agent and drops the role model that belonged to another agent', () => {
    const role = { agent: 'opencode', model: 'opencode-go/glm-5.2' };
    expect(resolveChoice(role, { agent: 'claude', model: 'sonnet' })).toEqual({ agent: 'claude', model: 'sonnet' });
    expect(resolveChoice(role, { agent: 'claude' })).toEqual({ agent: 'claude', model: '' });
  });

  it('puts the CLI shim dir and exe on the agent env only when known', () => {
    const base = { callsign: 'api', run: 'r1', repo: '/repo' };
    expect(agentEnv(base)).toEqual({ GITMOIRE_AGENT: 'api', GITMOIRE_RUN: 'r1', GITMOIRE_REPO: '/repo' });
    expect(agentEnv({ ...base, cli: { dir: 'C:/bin', exe: 'C:/g.exe' } })).toMatchObject({
      GITMOIRE_CLI: 'C:/g.exe',
      GITMOIRE_PATH_PREPEND: 'C:/bin',
    });
  });

  it('rejects models that could be read as flags or contain spaces', () => {
    expect(sanitizeModel('--yolo')).toBe('');
    expect(sanitizeModel('a b')).toBe('');
    expect(sanitizeModel(' claude-opus-5-5 ')).toBe('claude-opus-5-5');
  });

  it('sanitizes persisted roles', () => {
    expect(sanitizeRoles(undefined)).toEqual(DEFAULT_ROLES);
    expect(sanitizeRoles({ planner: { agent: 'claude', model: 'opus' }, reviewer: { agent: 'BAD AGENT', model: '-x' } })).toEqual({
      orchestrator: { agent: '', model: '' },
      planner: { agent: 'claude', model: 'opus' },
      developer: { agent: '', model: '' },
      reviewer: { agent: '', model: '' },
      fixer: { agent: '', model: '' },
    });
  });

  it('keeps the orchestrator and fixer roles', () => {
    const roles = sanitizeRoles({
      orchestrator: { agent: 'claude', model: 'opus' },
      fixer: { agent: 'codex', model: 'gpt-5.5' },
    });
    expect(roles.orchestrator).toEqual({ agent: 'claude', model: 'opus' });
    expect(roles.fixer).toEqual({ agent: 'codex', model: 'gpt-5.5' });
    expect(ROLE_IDS).toEqual(['orchestrator', 'planner', 'developer', 'reviewer', 'fixer']);
    expect(isRoleId('fixer')).toBe(true);
    expect(isRoleId('orchestrator')).toBe(true);
    expect(isRoleId('boss')).toBe(false);
  });

  it('keeps the role model unless the agent is overridden', () => {
    const role = { agent: 'claude', model: 'opus' };
    expect(resolveChoice(role)).toEqual(role);
    expect(resolveChoice(role, { agent: 'claude' })).toEqual(role);
    expect(resolveChoice(role, { agent: 'codex' })).toEqual({ agent: 'codex', model: '' });
    expect(resolveChoice(role, { agent: 'codex', model: 'gpt-x' })).toEqual({ agent: 'codex', model: 'gpt-x' });
    expect(resolveChoice(role, { model: 'haiku' })).toEqual({ agent: 'claude', model: 'haiku' });
  });
});

describe('cli model lists', () => {
  const list = [
    { id: 'gpt-5', label: 'GPT-5' },
    { id: 'claude-opus-5', label: 'Claude Opus 5' },
    { id: 'grok-4.7', label: 'Grok 4.7' },
  ];

  it('filters by id or label and keeps everything for an exact pick', () => {
    expect(filterModels(list, 'opus', 10).shown.map((m) => m.id)).toEqual(['claude-opus-5']);
    expect(filterModels(list, 'GROK', 10).shown).toHaveLength(1);
    expect(filterModels(list, 'gpt-5', 10).shown).toHaveLength(3);
    expect(filterModels(list, '', 2)).toMatchObject({ hidden: 1 });
  });

  it('merges static suggestions without duplicating ids', () => {
    expect(mergeModels(list, [{ id: 'gpt-5', label: 'x' }, { id: 'opus', label: 'opus' }]).map((m) => m.id)).toEqual([
      'gpt-5',
      'claude-opus-5',
      'grok-4.7',
      'opus',
    ]);
  });
});
