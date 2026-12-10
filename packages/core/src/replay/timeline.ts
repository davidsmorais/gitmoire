import type { RefInfo } from '../git/types';
import { layoutGraph, type LaneRef } from '../graph/layout';

export interface ReplayCommit {
  oid: string;
  summary: string;
  author: string;
  time: number;
  parents: string[];
  refs: RefInfo[];
  sourceIndex?: number;
  sourceLabel?: string;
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
  source?: number;
}

export interface ReplaySourceBand {
  index: number;
  label: string;
  laneStart: number;
  laneCount: number;
  firstIndex: number;
  count: number;
}

export interface ReplayModel {
  nodes: ReplayNode[];
  maxLane: number;
  total: number;
  sampled: boolean;
  bands: ReplaySourceBand[];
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

interface ReplayPlacement {
  lane: number;
  mergeLanes: number[];
  color: number;
}

export function buildReplayModel(commits: readonly ReplayCommit[], maxNodes = REPLAY_MAX_NODES): ReplayModel {
  const sampled = sampleReplay(commits, maxNodes);
  const merges = new Set(commits.filter((c) => c.parents.length > 1).map((c) => c.oid));
  const indexOf = new Map(sampled.map((c, i) => [c.oid, i]));
  const children = new Map<string, number>();
  for (const c of sampled) for (const p of c.parents) children.set(p, (children.get(p) ?? 0) + 1);

  const weights = sampled.map((c, i) => {
    if (i === 0) return 0;
    const gapHours = Math.max(0, c.time - sampled[i - 1].time) / 3600;
    return 1 + Math.min(Math.log1p(gapHours) / 6, 1);
  });
  const totalWeight = weights.reduce((sum, w) => sum + w, 0) || 1;
  const at: number[] = [];
  let acc = 0;
  for (const weight of weights) {
    acc += weight;
    at.push(sampled.length > 1 ? acc / totalWeight : 1);
  }

  const groups = new Map<number, number[]>();
  sampled.forEach((c, i) => {
    const source = c.sourceIndex ?? 0;
    const indices = groups.get(source);
    if (indices) indices.push(i);
    else groups.set(source, [i]);
  });
  const grouped = groups.size > 1;
  const placement = new Map<number, ReplayPlacement>();
  const bands: ReplaySourceBand[] = [];
  let maxLane = 0;

  const place = (indices: number[], laneStart: number) => {
    const local = new Set(indices);
    const graphInput = indices
      .slice()
      .reverse()
      .map((i) => {
        const c = sampled[i];
        const parents = c.parents
          .map((p) => indexOf.get(p))
          .filter((p): p is number => p !== undefined && local.has(p))
          .map((p) => sampled[p].oid);
        return { oid: c.oid, parents };
      });
    const { rows, maxLane: groupMaxLane } = layoutGraph(graphInput);
    for (const row of rows) {
      const i = indexOf.get(row.node.oid);
      if (i === undefined) continue;
      placement.set(i, {
        lane: laneStart + row.node.lane,
        mergeLanes: row.node.merges.map((m) => laneStart + m.lane),
        color: row.node.color,
      });
    }
    maxLane = Math.max(maxLane, laneStart + groupMaxLane);
    return groupMaxLane + 1;
  };

  if (grouped) {
    for (const [index, indices] of [...groups].sort((a, b) => a[0] - b[0])) {
      const laneStart = bands.reduce((sum, band) => sum + band.laneCount, 0);
      const laneCount = place(indices, laneStart);
      bands.push({
        index,
        label: sampled[indices[0]].sourceLabel ?? String(index),
        laneStart,
        laneCount,
        firstIndex: indices[0],
        count: indices.length,
      });
    }
  } else {
    place(sampled.map((_, i) => i), 0);
  }

  const nodes = sampled.map((c, index) => {
    const placed = placement.get(index);
    const parents = c.parents.map((p) => indexOf.get(p)).filter((p): p is number => p !== undefined);
    const lane = placed?.lane ?? 0;
    const color = grouped ? (c.sourceIndex ?? 0) : (placed?.color ?? 0);
    return {
      oid: c.oid,
      shortOid: c.oid.slice(0, 7),
      summary: c.summary,
      author: c.author,
      time: c.time,
      index,
      lane,
      color,
      parents,
      edges: [{ lane, color }, ...(placed?.mergeLanes ?? []).map((l) => ({ lane: l, color }))],
      refs: c.refs,
      isMerge: merges.has(c.oid),
      isFork: (children.get(c.oid) ?? 0) > 1,
      at: at[index],
      source: c.sourceIndex,
    };
  });
  return { nodes, maxLane, total: commits.length, sampled: sampled.length < commits.length, bands };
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
      sourceIndex: pick,
      sourceLabel: sources[pick].label,
    });
  }
}
