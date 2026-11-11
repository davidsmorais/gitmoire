import { describe, expect, it } from 'vitest';
import {
  MAX_VISIBLE_PANES,
  findAgentTarget,
  hasFreePaneSlot,
  listRunTargets,
  normalizePanes,
  paneGrid,
  targetKey,
  type AgentPane,
} from '@/features/agents/panes';

const spec = (callsign: string, run = 'r1'): AgentPane['spec'] => ({
  name: callsign,
  program: 'claude',
  args: [],
  cwd: '/repo',
  callsign,
  runId: run,
});

const tabs = [
  {
    id: 't1',
    runId: 'r1',
    callsign: 'orchestrator',
    panes: [
      { id: 'p1', spec: spec('worker-a') },
      { id: 'p2' },
    ],
  },
  { id: 't2', runId: 'r2', callsign: 'orchestrator' },
];

describe('normalizePanes', () => {
  it('migrates bare string ids', () => {
    expect(normalizePanes(['a', 'b'])).toEqual([{ id: 'a' }, { id: 'b' }]);
  });
  it('keeps specs, drops junk and duplicates', () => {
    const out = normalizePanes([{ id: 'a', spec: spec('x') }, 'a', 3, null, { id: 'b', spec: { nope: 1 } }]);
    expect(out).toEqual([{ id: 'a', spec: spec('x') }, { id: 'b' }]);
  });
  it('handles non-arrays', () => {
    expect(normalizePanes(undefined)).toEqual([]);
  });
});

describe('slots', () => {
  it('allows up to four visible panes', () => {
    expect(hasFreePaneSlot({ panes: [{ id: 'a' }, { id: 'b' }] })).toBe(true);
    expect(hasFreePaneSlot({ panes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] })).toBe(false);
    expect(MAX_VISIBLE_PANES).toBe(4);
  });
});

describe('targets', () => {
  it('resolves tabs and panes', () => {
    expect(findAgentTarget(tabs, 'r1', 'orchestrator')).toEqual({ tabId: 't1', paneId: null });
    expect(findAgentTarget(tabs, 'r1', 'worker-a')).toEqual({ tabId: 't1', paneId: 'p1' });
    expect(findAgentTarget(tabs, 'r2', 'worker-a')).toBeNull();
  });
  it('lists run targets', () => {
    expect(listRunTargets(tabs, 'r1').map((t) => t.callsign)).toEqual(['orchestrator', 'worker-a']);
  });
  it('builds session keys', () => {
    expect(targetKey({ tabId: 't1', paneId: null })).toBe('t1');
    expect(targetKey({ tabId: 't1', paneId: 'p1' })).toBe('t1::p1');
  });
});

describe('paneGrid', () => {
  it('lays out 1-4 panes', () => {
    expect(paneGrid(1)).toMatchObject({ cols: 1, rows: 1 });
    expect(paneGrid(2)).toMatchObject({ cols: 2, rows: 1 });
    const three = paneGrid(3);
    expect(three.slots[0].rowSpan).toBe(2);
    expect(paneGrid(4).slots.map((s) => [s.col, s.row])).toEqual([
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
    ]);
  });
});
