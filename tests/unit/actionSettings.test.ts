import { describe, expect, it } from 'vitest';
import {
  effectiveActionsFor,
  effectiveRunHooksFor,
  sanitizeCustomActions,
  sanitizeRepoCustomActions,
  type CustomAction,
} from '@/features/settings/store';

function action(id: string, label: string): CustomAction {
  return {
    id,
    label,
    command: 'npm',
    args: [],
    cwdMode: 'repo',
    runIn: 'terminal',
    confirm: false,
    icon: '',
    shortcut: '',
  };
}

describe('custom action settings', () => {
  it('sanitizes, defaults and drops incomplete entries', () => {
    const result = sanitizeCustomActions([
      {
        label: 'Deploy',
        command: 'npm',
        args: ['run', 'deploy'],
        runIn: 'background',
        cwdMode: 'worktree',
        confirm: true,
        shortcut: 'ctrl+shift+3',
      },
      { label: 'Missing command' },
      { command: 'missing-label' },
      'nonsense',
    ]);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      label: 'Deploy',
      command: 'npm',
      args: ['run', 'deploy'],
      runIn: 'background',
      cwdMode: 'worktree',
      confirm: true,
      shortcut: 'ctrl+shift+3',
    });
  });

  it('rejects invalid run modes and shortcuts', () => {
    const [action] = sanitizeCustomActions([
      { label: 'x', command: 'x', runIn: 'evil', cwdMode: 'evil', shortcut: 'meta+q' },
    ]);
    expect(action.runIn).toBe('terminal');
    expect(action.cwdMode).toBe('repo');
    expect(action.shortcut).toBe('');
  });

  it('keeps per-repo overrides only when non-empty', () => {
    const result = sanitizeRepoCustomActions({
      '/a': [{ label: 'A', command: 'a' }],
      '/b': [],
      '/c': 'nope',
    });
    expect(Object.keys(result)).toEqual(['/a']);
  });

  it('lets per-repo actions override global actions of the same id', () => {
    const global = [action('a', 'Global A'), action('b', 'Global B')];
    const perRepo = { '/r': [action('b', 'Repo B')] };
    const effective = effectiveActionsFor(global, perRepo, '/r');
    expect(effective.map((entry) => entry.id)).toEqual(['a', 'b']);
    expect(effective.find((entry) => entry.id === 'b')?.label).toBe('Repo B');
    expect(effectiveActionsFor(global, perRepo, '/other')).toBe(global);
  });

  it('defaults run-hooks off and honours per-repo overrides', () => {
    expect(effectiveRunHooksFor({}, '/r')).toBe(false);
    expect(effectiveRunHooksFor({ '/r': true }, '/r')).toBe(true);
    expect(effectiveRunHooksFor({ '/r': true }, '/other')).toBe(false);
    expect(effectiveRunHooksFor({ '/r': true }, null)).toBe(false);
  });
});
