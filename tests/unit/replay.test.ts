import { describe, expect, it } from 'vitest';
import { buildReplayModel, mergeReplays, revealedCount, sampleReplay, type ReplayCommit } from '@darkmagicstudios/core';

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

const sourced = (oid: string, parents: string[], time: number, sourceIndex: number, sourceLabel: string): ReplayCommit => ({
  ...commit(oid, parents, time),
  sourceIndex,
  sourceLabel,
});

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

describe('replay merges', () => {
  it('keeps a merge whose second parent is outside the range', () => {
    const model = buildReplayModel([commit('a', [], 0), commit('m', ['a', 'outside'], 60)]);
    expect(model.nodes[1].isMerge).toBe(true);
  });

  it('keeps a sampled side branch distinct from the mainline', () => {
    const history: ReplayCommit[] = [commit('root', [], 0)];
    for (let i = 0; i < 40; i++) history.push(commit(`main${i}`, [i === 0 ? 'root' : `main${i - 1}`], 60 + i * 120));
    for (let i = 0; i < 40; i++) history.push(commit(`side${i}`, [i === 0 ? 'root' : `side${i - 1}`], 120 + i * 120));
    history.push(commit('merge', ['main39', 'side39'], 10_000));
    for (let i = 0; i < 40; i++) history.push(commit(`tail${i}`, [i === 0 ? 'merge' : `tail${i - 1}`], 10_060 + i * 60));
    const sampled = sampleReplay(history, 8);
    const merge = sampled.find((c) => c.oid === 'merge');
    expect(merge?.parents).toHaveLength(2);
    expect(buildReplayModel(history, 8).nodes.find((n) => n.oid === 'merge')?.isMerge).toBe(true);
  });

  it('keeps every merge before side tips when the budget is tight', () => {
    const history: ReplayCommit[] = [commit('root', [], 0)];
    let main = 'root';
    for (let b = 0; b < 6; b++) {
      history.push(commit(`side${b}`, [main], b * 1000 + 100));
      history.push(commit(`main${b}`, [main], b * 1000 + 200));
      history.push(commit(`merge${b}`, [`main${b}`, `side${b}`], b * 1000 + 300));
      main = `merge${b}`;
    }
    for (let i = 0; i < 20; i++) history.push(commit(`tail${i}`, [i === 0 ? main : `tail${i - 1}`], 10_000 + i * 60));
    const oids = sampleReplay(history, 10).map((c) => c.oid);
    for (let b = 0; b < 6; b++) expect(oids).toContain(`merge${b}`);
  });
});


describe('demoReplay', () => {
  it('narrows to a valid range and rejects a reversed one', async () => {
    const { demoReplay } = await import('@/core/demo');
    const range = demoReplay({ to: 'v0.4.0' });
    const start = range[range.length - 3].oid.slice(0, 7);
    expect(demoReplay({ from: start, to: 'v0.4.0' })).toHaveLength(3);
    expect(() => demoReplay({ from: 'main', to: 'v0.4.0' })).toThrow('not an ancestor');
    expect(() => demoReplay({ from: 'nope-not-a-ref' })).toThrow('not found');
    expect(demoReplay({ from: 'v0.3.0', to: 'develop' }).length).toBeGreaterThan(0);
    expect(demoReplay({ to: 'HEAD' })).toHaveLength(demoReplay({}).length);
  });
});

describe('mergeReplays', () => {
  it('interleaves repositories by time, keeps per-repo order and namespaces oids', () => {
    const a = [commit('a1', [], 100), commit('a2', ['a1'], 300)];
    const b = [commit('b1', [], 200)];
    const merged = mergeReplays([{ label: 'alpha', commits: a }, { label: 'beta', commits: b }]);
    expect(merged.map((c) => c.oid)).toEqual(['a1@0', 'b1@1', 'a2@0']);
    expect(merged[2].parents).toEqual(['a1@0']);
    expect(merged[1].summary).toBe('beta · commit b1');
    const model = buildReplayModel(merged);
    expect(model.nodes).toHaveLength(3);
    expect(model.nodes[0].shortOid).toBe('a1@0');
    expect(merged.map((c) => c.sourceIndex)).toEqual([0, 1, 0]);
    expect(merged.map((c) => c.sourceLabel)).toEqual(['alpha', 'beta', 'alpha']);
  });

  it('groups lanes and colors by source repository', () => {
    const a = [sourced('a1', [], 100, 0, 'alpha'), sourced('a2', ['a1'], 300, 0, 'alpha'), sourced('a3', ['a1'], 320, 0, 'alpha')];
    const b = [sourced('b1', [], 200, 1, 'beta'), sourced('b2', ['b1'], 250, 1, 'beta')];
    const model = buildReplayModel(mergeReplays([{ label: 'alpha', commits: a }, { label: 'beta', commits: b }]));
    expect(model.bands).toEqual([
      { index: 0, label: 'alpha', laneStart: 0, laneCount: 2, firstIndex: 0, count: 3 },
      { index: 1, label: 'beta', laneStart: 2, laneCount: 1, firstIndex: 1, count: 2 },
    ]);
    expect(model.maxLane).toBe(2);
    const lanesA = new Set(model.nodes.filter((n) => n.source === 0).map((n) => n.lane));
    const lanesB = new Set(model.nodes.filter((n) => n.source === 1).map((n) => n.lane));
    for (const lane of lanesA) expect(lanesB.has(lane)).toBe(false);
    expect(model.nodes.filter((n) => n.source === 0).every((n) => n.color === 0)).toBe(true);
    expect(model.nodes.filter((n) => n.source === 1).every((n) => n.color === 1)).toBe(true);
    const beta = model.nodes.find((n) => n.source === 1 && n.parents.length > 0);
    expect(beta?.edges[0].lane).toBeGreaterThanOrEqual(model.bands[1].laneStart);
  });

  it('keeps single-repository replays ungrouped', () => {
    expect(buildReplayModel(linear(5)).bands).toEqual([]);
  });
});
