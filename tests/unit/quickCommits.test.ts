import { describe, expect, it } from 'vitest';
import {
  QUICK_COMMIT_MAX,
  effectiveQuickCommitsFor,
  sanitizeQuickCommits,
  sanitizeRepoQuickCommits,
  type QuickCommit,
} from '@/features/settings/store';
import { COEXISTING_SCOPES, KEYMAP, bindingScopes } from '@/shared/keymap';

function commit(overrides: Partial<QuickCommit> = {}): QuickCommit {
  return {
    id: 'id-1',
    summary: 'Fix the flaky test',
    body: 'Retry with backoff',
    createdAt: 1700000000000,
    usageCount: 0,
    ...overrides,
  };
}

describe('sanitizeQuickCommits', () => {
  it('returns an empty list for non-array input', () => {
    expect(sanitizeQuickCommits(null)).toEqual([]);
    expect(sanitizeQuickCommits(undefined)).toEqual([]);
    expect(sanitizeQuickCommits({})).toEqual([]);
    expect(sanitizeQuickCommits('nope')).toEqual([]);
  });

  it('trims summary and body', () => {
    const [result] = sanitizeQuickCommits([commit({ summary: '  Trim me  ', body: '  details  ' })]);
    expect(result.summary).toBe('Trim me');
    expect(result.body).toBe('details');
  });

  it('drops entries with an empty summary after trimming', () => {
    const result = sanitizeQuickCommits([
      commit({ id: 'keep', summary: 'Real work' }),
      commit({ id: 'blank', summary: '   ', body: 'no summary' }),
      { id: 'missing' },
      'nonsense',
      null,
    ]);
    expect(result.map((entry) => entry.id)).toEqual(['keep']);
  });

  it('caps the list at the quick commit maximum', () => {
    const many = Array.from({ length: QUICK_COMMIT_MAX + 10 }, (_, i) =>
      commit({ id: `c-${i}`, summary: `Work ${i}` }),
    );
    expect(sanitizeQuickCommits(many)).toHaveLength(QUICK_COMMIT_MAX);
  });

  it('heals invalid timestamps, usage counts and missing ids', () => {
    const [result] = sanitizeQuickCommits([
      { summary: 'Healed', createdAt: 'bad', usageCount: -3 },
    ]);
    expect(result.id.length).toBeGreaterThan(0);
    expect(result.createdAt).toEqual(expect.any(Number));
    expect(result.usageCount).toBe(0);
  });

  it('floors fractional usage counts and keeps positive integers', () => {
    const [floored, kept] = sanitizeQuickCommits([
      commit({ id: 'a', usageCount: 2.9 }),
      commit({ id: 'b', usageCount: 4 }),
    ]);
    expect(floored.usageCount).toBe(2);
    expect(kept.usageCount).toBe(4);
  });
});

describe('sanitizeRepoQuickCommits', () => {
  it('keeps per-repo lists only when non-empty', () => {
    const result = sanitizeRepoQuickCommits({
      '/a': [commit({ id: 'a' })],
      '/b': [],
      '/c': 'nope',
      '/d': [{ summary: '   ' }],
    });
    expect(Object.keys(result)).toEqual(['/a']);
  });

  it('returns an empty map for non-object input', () => {
    expect(sanitizeRepoQuickCommits(null)).toEqual({});
    expect(sanitizeRepoQuickCommits([])).toEqual({});
  });
});

describe('effectiveQuickCommitsFor', () => {
  it('merges global and repo entries with scope tags', () => {
    const global = [commit({ id: 'g', summary: 'Global fix' })];
    const perRepo = { '/r': [commit({ id: 'r', summary: 'Repo fix' })] };
    const effective = effectiveQuickCommitsFor(global, perRepo, '/r');
    expect(effective).toHaveLength(2);
    expect(effective[0]).toMatchObject({ id: 'g', scope: 'global' });
    expect(effective[1]).toMatchObject({ id: 'r', scope: 'repo' });
  });

  it('returns only global entries without a repo path', () => {
    const global = [commit({ id: 'g' })];
    const perRepo = { '/r': [commit({ id: 'r' })] };
    expect(effectiveQuickCommitsFor(global, perRepo, null).map((entry) => entry.id)).toEqual([
      'g',
    ]);
  });

  it('ignores other repositories when scoping', () => {
    const global = [commit({ id: 'g' })];
    const perRepo = { '/r': [commit({ id: 'r' })] };
    expect(effectiveQuickCommitsFor(global, perRepo, '/other').map((entry) => entry.id)).toEqual([
      'g',
    ]);
  });
});

describe('quick commits keymap', () => {
  it('binds alt+p exactly once to the quick commits entry', () => {
    const owners = KEYMAP.filter((binding) => (binding.keys as readonly string[]).includes('alt+p'));
    expect(owners.map((binding) => binding.id)).toEqual(['repo.quickCommits']);
  });

  it('keeps alt+p collision-free among live-together scopes', () => {
    for (const scopes of COEXISTING_SCOPES) {
      if (!(scopes as readonly string[]).includes('repo')) continue;
      const seen = new Map<string, string>();
      for (const binding of KEYMAP) {
        if ('reference' in binding && binding.reference) continue;
        if (!bindingScopes(binding).some((scope) => (scopes as readonly string[]).includes(scope))) continue;
        for (const combo of binding.keys) {
          expect(
            seen.get(combo),
            `${combo} bound by ${seen.get(combo)} and ${binding.id}`,
          ).toBeUndefined();
          seen.set(combo, binding.id);
        }
      }
    }
  });
});
