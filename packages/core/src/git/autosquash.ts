import type { RebaseTodoAction } from './types';

export interface AutosquashInput {
  oid: string;
  summary: string;
}

export interface AutosquashStep {
  oid: string;
  action: RebaseTodoAction;
}

export interface AutosquashPlan {
  steps: AutosquashStep[];
  folded: number;
}

const PREFIX = /^(fixup|squash)! /;

export const isFixupSummary = (summary: string): boolean => PREFIX.test(summary);

const parseFixup = (summary: string): { kind: 'fixup' | 'squash'; target: string } | null => {
  const first = PREFIX.exec(summary);
  if (!first) return null;
  let target = summary.slice(first[0].length);
  while (PREFIX.test(target)) target = target.replace(PREFIX, '');
  return { kind: first[1] as 'fixup' | 'squash', target };
};

const findTarget = (oldestFirst: AutosquashInput[], index: number, target: string): number => {
  for (let j = index - 1; j >= 0; j -= 1) {
    if (!isFixupSummary(oldestFirst[j].summary) && oldestFirst[j].summary === target) return j;
  }
  for (let j = index - 1; j >= 0; j -= 1) {
    const candidate = oldestFirst[j];
    if (isFixupSummary(candidate.summary)) continue;
    if (candidate.summary.startsWith(target) || candidate.oid.startsWith(target)) return j;
  }
  return -1;
};

export const planAutosquash = (oldestFirst: AutosquashInput[]): AutosquashPlan => {
  const attached = new Map<string, AutosquashStep[]>();
  const placed = new Set<string>();
  for (let i = 0; i < oldestFirst.length; i += 1) {
    const parsed = parseFixup(oldestFirst[i].summary);
    if (!parsed || parsed.target.length === 0) continue;
    const found = findTarget(oldestFirst, i, parsed.target);
    if (found < 0) continue;
    const key = oldestFirst[found].oid;
    const list = attached.get(key) ?? [];
    list.push({ oid: oldestFirst[i].oid, action: parsed.kind });
    attached.set(key, list);
    placed.add(oldestFirst[i].oid);
  }
  const steps: AutosquashStep[] = [];
  let folded = 0;
  for (const commit of oldestFirst) {
    if (placed.has(commit.oid)) continue;
    steps.push({ oid: commit.oid, action: 'pick' });
    for (const step of attached.get(commit.oid) ?? []) {
      steps.push(step);
      folded += 1;
    }
  }
  return { steps, folded };
};
