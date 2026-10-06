import { describe, expect, it } from 'vitest';
import {
  effectiveWorktreeSetupScriptFor,
  sanitizeWorktreeSetupScripts,
} from '@/features/settings/store';

describe('sanitizeWorktreeSetupScripts', () => {
  it('keeps string entries keyed by main repo path', () => {
    expect(sanitizeWorktreeSetupScripts({ '/repo/a': 'pnpm install' })).toEqual({
      '/repo/a': 'pnpm install',
    });
  });

  it('drops blank entries so empty strings fall back to global', () => {
    expect(sanitizeWorktreeSetupScripts({ '/repo/a': '   ', '/repo/b': 'make setup' })).toEqual({
      '/repo/b': 'make setup',
    });
  });

  it('heals non-object blobs to an empty map', () => {
    expect(sanitizeWorktreeSetupScripts(null)).toEqual({});
    expect(sanitizeWorktreeSetupScripts(['pnpm install'])).toEqual({});
    expect(sanitizeWorktreeSetupScripts({ '/repo/a': 42 })).toEqual({});
  });
});

describe('effectiveWorktreeSetupScriptFor', () => {
  it('prefers the per-repo override over the global script', () => {
    expect(
      effectiveWorktreeSetupScriptFor({ '/repo/a': 'pnpm install --offline' }, 'pnpm install', '/repo/a'),
    ).toBe('pnpm install --offline');
  });

  it('falls back to global when no override exists', () => {
    expect(effectiveWorktreeSetupScriptFor({}, 'pnpm install', '/repo/a')).toBe('pnpm install');
  });

  it('falls back to global when the override is blank', () => {
    expect(effectiveWorktreeSetupScriptFor({ '/repo/a': '  ' }, 'pnpm install', '/repo/a')).toBe(
      'pnpm install',
    );
  });

  it('never leaks another repo override', () => {
    expect(
      effectiveWorktreeSetupScriptFor({ '/repo/a': 'make setup' }, 'pnpm install', '/repo/b'),
    ).toBe('pnpm install');
  });

  it('falls back to global without a repo path', () => {
    expect(
      effectiveWorktreeSetupScriptFor({ '/repo/a': 'make setup' }, 'pnpm install', null),
    ).toBe('pnpm install');
  });
});
