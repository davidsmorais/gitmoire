import type { RefInfo } from '../git/types';
import { layoutGraph, type LaneRef } from '../graph/layout';

export interface ReplayCommit {
  oid: string;
  summary: string;
  author: string;
  time: number;
  parents: string[];
  refs: RefInfo[];
}

export interface ReplayQuery {
  since?: number;
  until?: number;
  from?: string;
  to?: string;
  limit?: number;
}

export interface ReplayNode {
  oid: string;
  shortOid: string;
  summary: string;
  author: string;
  time: number;
  index: number;
  lane: number;
  color: number;
  parents: number[];
  edges: LaneRef[];
  refs: RefInfo[];
  isMerge: boolean;
  isFork: boolean;
  at: number;
}

export interface ReplayModel {
  nodes: ReplayNode[];
  maxLane: number;
  total: number;
  sampled: boolean;
}

export const REPLAY_MAX_NODES = 600;

const isLandmark = (commit: ReplayCommit, children: number): boolean =>
  commit.refs.length > 0 || commit.parents.length !== 1 || children > 1;

export function sampleReplay(commits: readonly ReplayCommit[], maxNodes = REPLAY_MAX_NODES): ReplayCommit[] {
  if (commits.length <= maxNodes) return commits.slice();
  const children = new Map<string, number>();
  for (const commit of commits) {
    for (const parent of commit.parents) children.set(parent, (children.get(parent) ?? 0) + 1);
  }
  const sideTips = new Set(commits.flatMap((commit) => commit.parents.slice(1)));
  const keep = new Set<number>([0, commits.length - 1]);
  const landmarks: number[] = [];
  const plain: number[] = [];
  const sides: number[] = [];
  commits.forEach((commit, i) => {
    if (i === 0 || i === commits.length - 1) return;
    (isLandmark(commit, children.get(commit.oid) ?? 0) ? landmarks : sideTips.has(commit.oid) ? sides : plain).push(i);
  });
  const pick = (from: number[], budget: number) => {
    if (budget <= 0) return;
    if (from.length <= budget) {
      for (const i of from) keep.add(i);
      return;
    }
    const step = from.length / budget;
    for (let k = 0; k < budget; k++) keep.add(from[Math.floor(k * step)]);
  };
  const tagged = landmarks.filter((i) => commits[i].refs.length > 0);
  const structural = landmarks.filter((i) => commits[i].refs.length === 0);
  pick(tagged, maxNodes - keep.size);
  pick(structural, maxNodes - keep.size);
  pick(sides, maxNodes - keep.size);
  pick(plain, maxNodes - keep.size);

  const byOid = new Map(commits.map((c) => [c.oid, c]));
  const kept = new Set<string>();
  for (const i of keep) kept.add(commits[i].oid);
  const resolved = new Map<string, string | null>();
  const resolve = (oid: string): string | null => {
    const trail: string[] = [];
    let current: string | null = oid;
    while (current !== null && !kept.has(current) && !resolved.has(current)) {
      trail.push(current);
      current = byOid.get(current)?.parents[0] ?? null;
    }
    const target = current === null ? null : kept.has(current) ? current : (resolved.get(current) ?? null);
    for (const oidOnTrail of trail) resolved.set(oidOnTrail, target);
    return target;
  };
  return [...keep]
    .sort((a, b) => a - b)
    .map((i) => {
      const commit = commits[i];
      const parents = [...new Set(commit.parents.map(resolve).filter((p): p is string => p !== null))];
      return { ...commit, parents };
    });
}

export function buildReplayModel(commits: readonly ReplayCommit[], maxNodes = REPLAY_MAX_NODES): ReplayModel {
  const sampled = sampleReplay(commits, maxNodes);
  const merges = new Set(commits.filter((c) => c.parents.length > 1).map((c) => c.oid));
  const indexOf = new Map(sampled.map((c, i) => [c.oid, i]));
  const graphInput = sampled
    .map((c) => ({ oid: c.oid, parents: c.parents.filter((p) => indexOf.has(p)) }))
    .reverse();
  const { rows, maxLane } = layoutGraph(graphInput);
  const placement = new Map(rows.map((row) => [row.node.oid, row.node]));
  const children = new Map<string, number>();
  for (const c of graphInput) for (const p of c.parents) children.set(p, (children.get(p) ?? 0) + 1);

  const weights = sampled.map((c, i) => {
    if (i === 0) return 0;
    const gapHours = Math.max(0, c.time - sampled[i - 1].time) / 3600;
    return 1 + Math.min(Math.log1p(gapHours) / 6, 1);
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  let acc = 0;

  const nodes = sampled.map((c, index) => {
    acc += weights[index];
    const node = placement.get(c.oid);
    const parents = c.parents.map((p) => indexOf.get(p)).filter((p): p is number => p !== undefined);
    return {
      oid: c.oid,
      shortOid: c.oid.slice(0, 7),
      summary: c.summary,
      author: c.author,
      time: c.time,
      index,
      lane: node?.lane ?? 0,
      color: node?.color ?? 0,
      parents,
      edges: [{ lane: node?.lane ?? 0, color: node?.color ?? 0 }, ...(node?.merges ?? [])],
      refs: c.refs,
      isMerge: merges.has(c.oid),
      isFork: (children.get(c.oid) ?? 0) > 1,
      at: sampled.length > 1 ? acc / totalWeight : 1,
    };
  });
  return { nodes, maxLane, total: commits.length, sampled: sampled.length < commits.length };
}

export function revealedCount(model: ReplayModel, progress: number): number {
  const { nodes } = model;
  let lo = 0;
  let hi = nodes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (nodes[mid].at <= progress) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface ReplaySource {
  label: string;
  commits: readonly ReplayCommit[];
}

export function mergeReplays(sources: readonly ReplaySource[]): ReplayCommit[] {
  const heads = sources.map(() => 0);
  const merged: ReplayCommit[] = [];
  for (;;) {
    let pick = -1;
    for (let i = 0; i < sources.length; i++) {
      const head = sources[i].commits[heads[i]];
      if (head && (pick === -1 || head.time < sources[pick].commits[heads[pick]].time)) pick = i;
    }
    if (pick === -1) return merged;
    const commit = sources[pick].commits[heads[pick]++];
    merged.push({
      ...commit,
      oid: `${commit.oid}@${pick}`,
      parents: commit.parents.map((parent) => `${parent}@${pick}`),
      summary: `${sources[pick].label} · ${commit.summary}`,
    });
  }
}
