import { describe, expect, it } from 'vitest';
import { expandActionArgs } from '@/features/actions/expand';

describe('expandActionArgs', () => {
  it('substitutes each supported placeholder', () => {
    const out = expandActionArgs(
      ['--repo', '{repo}', '--branch', '{branch}', '{sha}', '{file}'],
      { repo: '/work/app', branch: 'main', sha: 'abc123', file: 'src/x.ts' },
    );
    expect(out).toEqual(['--repo', '/work/app', '--branch', 'main', 'abc123', 'src/x.ts']);
  });

  it('leaves unknown tokens literal and file empty without a selection', () => {
    const out = expandActionArgs(['{nope}', '{file}'], {
      repo: 'r',
      branch: 'b',
      sha: 's',
      file: null,
    });
    expect(out).toEqual(['{nope}', '']);
  });

  it('keeps hostile branch names as a single argv element', () => {
    const hostile = 'a; rm -rf / && $(whoami) `id`';
    const out = expandActionArgs(['--branch={branch}', '{branch}'], {
      repo: 'r',
      branch: hostile,
      sha: 's',
    });
    expect(out).toHaveLength(2);
    expect(out[0]).toBe(`--branch=${hostile}`);
    expect(out[1]).toBe(hostile);
  });

  it('does not merge or split elements containing spaces or newlines', () => {
    const name = 'feat one\ntwo';
    const out = expandActionArgs(['{branch}'], { repo: 'r', branch: name, sha: 's' });
    expect(out).toEqual([name]);
  });
});
