import { describe, expect, it } from 'vitest';
import { buildReplayModel, revealedCount, sampleReplay, type ReplayCommit } from '@darkmagicstudios/core';

const commit = (oid: string, parents: string[], time: number, refs: ReplayCommit['refs'] = []): ReplayCommit => ({
  oid,
  summary: `commit ${oid}`,
  author: 'Test',
  time,
  parents,
  refs,
});

const linear = (count: number): ReplayCommit[] =>
  Array.from({ length: count }, (_, i) => commit(`c${i}`, i === 0 ? [] : [`c${i - 1}`], i * 60));

describe('sampleReplay', () => {
  it('keeps short histories untouched', () => {
    const commits = linear(10);
    expect(sampleReplay(commits, 50)).toEqual(commits);
  });

  it('caps long histories and keeps the first and last commits', () => {
    const sampled = sampleReplay(linear(5000), 200);
    expect(sampled.length).toBeLessThanOrEqual(200);
    expect(sampled[0].oid).toBe('c0');
    expect(sampled[sampled.length - 1].oid).toBe('c4999');
  });

  it('reconnects parents to the nearest kept ancestor', () => {
    const sampled = sampleReplay(linear(1000), 20);
    const kept = new Set(sampled.map((c) => c.oid));
    for (const c of sampled.slice(1)) {
      expect(c.parents).toHaveLength(1);
      expect(kept.has(c.parents[0])).toBe(true);
    }
  });

  it('prefers tagged commits and merges over plain ones', () => {
    const commits = linear(1000);
    commits[500] = { ...commits[500], refs: [{ kind: 'tag', name: 'refs/tags/v1', shorthand: 'v1' }] };
    commits.push(commit('side', ['c700'], 1_000_000));
    commits.push(commit('merge', ['c999', 'side'], 1_000_100));
    const sampled = sampleReplay(commits, 30);
    const oids = sampled.map((c) => c.oid);
    expect(oids).toContain('c500');
    expect(oids).toContain('merge');
    expect(oids).toContain('c700');
    expect(sampled.find((c) => c.oid === 'merge')?.parents).toHaveLength(2);
  });
});

describe('buildReplayModel', () => {
  it('lays out branches and merges in separate lanes', () => {
    const commits = [
      commit('a', [], 0),
      commit('b', ['a'], 10),
      commit('c', ['a'], 20),
      commit('d', ['b', 'c'], 30, [{ kind: 'tag', name: 'refs/tags/v1', shorthand: 'v1' }]),
    ];
    const model = buildReplayModel(commits);
    expect(model.nodes.map((n) => n.oid)).toEqual(['a', 'b', 'c', 'd']);
    expect(model.maxLane).toBeGreaterThan(0);
    expect(model.nodes[3].isMerge).toBe(true);
    expect(model.nodes[3].parents).toEqual([1, 2]);
    expect(model.nodes[0].isFork).toBe(true);
    expect(new Set(model.nodes.map((n) => n.lane)).size).toBeGreaterThan(1);
  });

  it('spreads reveal times monotonically from 0 to 1', () => {
    const model = buildReplayModel(linear(50));
    expect(model.nodes[0].at).toBe(0);
    expect(model.nodes[49].at).toBeCloseTo(1);
    for (let i = 1; i < 50; i++) expect(model.nodes[i].at).toBeGreaterThan(model.nodes[i - 1].at);
  });

  it('marks sampled models and keeps the original total', () => {
    const model = buildReplayModel(linear(2000), 100);
    expect(model.sampled).toBe(true);
    expect(model.total).toBe(2000);
    expect(model.nodes.length).toBeLessThanOrEqual(100);
  });

  it('counts revealed nodes for a progress value', () => {
    const model = buildReplayModel(linear(11));
    expect(revealedCount(model, 0)).toBe(1);
    expect(revealedCount(model, 1)).toBe(11);
    expect(revealedCount(model, 0.5)).toBeGreaterThan(1);
    expect(revealedCount(model, 0.5)).toBeLessThan(11);
  });
});
