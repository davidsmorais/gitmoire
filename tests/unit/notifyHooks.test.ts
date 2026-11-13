import { describe, expect, it } from 'vitest';
import { hookFamily, notifyArgsFor } from '@/features/agents/notifyHooks';

const env = { GITMOIRE_AGENT: 'a', GITMOIRE_CLI: 'C:/g/gitmoire.exe' };

describe('notifyHooks', () => {
  it('detects families', () => {
    expect(hookFamily('C:/x/claude.exe')).toBe('claude');
    expect(hookFamily('agy')).toBe('antigravity');
    expect(hookFamily('cursor-agent')).toBe('cursor');
    expect(hookFamily('opencode')).toBeNull();
  });
  it('injects claude hooks for waiting and done', () => {
    const [flag, json] = notifyArgsFor('claude', [], env);
    expect(flag).toBe('--settings');
    const hooks = JSON.parse(json).hooks;
    expect(hooks.Notification[0].hooks[0].command).toContain('--status waiting');
    expect(hooks.Stop[0].hooks[0].command).toContain('C:/g/gitmoire.exe');
  });
  it('injects codex notify and skips without identity', () => {
    expect(notifyArgsFor('codex', [], env)[1]).toContain('"--hook"');
    expect(notifyArgsFor('codex', [], {})).toEqual([]);
  });
});
