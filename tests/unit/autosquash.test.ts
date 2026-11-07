import { describe, expect, it } from 'vitest';
import { planAutosquash } from '@darkmagicstudios/core';

const c = (oid: string, summary: string) => ({ oid, summary });

describe('planAutosquash', () => {
  it('moves a fixup directly under its target', () => {
    const plan = planAutosquash([c('a1', 'add login'), c('b2', 'add logout'), c('c3', 'fixup! add login')]);
    expect(plan.steps).toEqual([
      { oid: 'a1', action: 'pick' },
      { oid: 'c3', action: 'fixup' },
      { oid: 'b2', action: 'pick' },
    ]);
    expect(plan.folded).toBe(1);
  });

  it('uses squash for squash! and keeps several fixups in order', () => {
    const plan = planAutosquash([c('a1', 'one'), c('b2', 'two'), c('c3', 'squash! one'), c('d4', 'fixup! one')]);
    expect(plan.steps.map((s) => `${s.oid}:${s.action}`)).toEqual(['a1:pick', 'c3:squash', 'd4:fixup', 'b2:pick']);
  });

  it('resolves chained prefixes to the original target', () => {
    const plan = planAutosquash([c('a1', 'one'), c('b2', 'fixup! one'), c('c3', 'fixup! fixup! one')]);
    expect(plan.steps.map((s) => s.oid)).toEqual(['a1', 'b2', 'c3']);
    expect(plan.folded).toBe(2);
  });

  it('matches by subject prefix or oid prefix', () => {
    const byPrefix = planAutosquash([c('a1', 'add login form'), c('b2', 'other'), c('c3', 'fixup! add login')]);
    expect(byPrefix.steps.map((s) => s.oid)).toEqual(['a1', 'c3', 'b2']);
    const byOid = planAutosquash([c('abc123', 'x'), c('b2', 'other'), c('c3', 'fixup! abc123')]);
    expect(byOid.steps.map((s) => s.oid)).toEqual(['abc123', 'c3', 'b2']);
  });

  it('leaves unmatched fixups in place', () => {
    const plan = planAutosquash([c('a1', 'fixup! missing'), c('b2', 'work')]);
    expect(plan.steps).toEqual([
      { oid: 'a1', action: 'pick' },
      { oid: 'b2', action: 'pick' },
    ]);
    expect(plan.folded).toBe(0);
  });

  it('is a no-op without fixups', () => {
    const plan = planAutosquash([c('a1', 'one'), c('b2', 'two')]);
    expect(plan.folded).toBe(0);
    expect(plan.steps.map((s) => s.oid)).toEqual(['a1', 'b2']);
  });
});
