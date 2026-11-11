import type { WizardAvatar } from './wizard/types';

export const MAX_VISIBLE_PANES = 4;
export const PANE_AUTO_CLOSE_MS = 5000;

export interface AgentPaneSpec {
  name: string;
  program: string;
  args: string[];
  cwd: string;
  commandId?: string;
  color?: string;
  icon?: string;
  avatar?: WizardAvatar;
  callsign?: string;
  runId?: string;
  env?: Record<string, string>;
  initialPrompt?: string;
}

export interface AgentPane {
  id: string;
  spec?: AgentPaneSpec;
  exited?: boolean;
}

export interface AgentTarget {
  tabId: string;
  paneId: string | null;
}

interface TargetSource {
  id: string;
  runId?: string;
  callsign?: string;
  panes?: AgentPane[];
}

export function normalizePanes(raw: unknown): AgentPane[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const panes: AgentPane[] = [];
  for (const entry of raw) {
    let pane: AgentPane | null = null;
    if (typeof entry === 'string' && entry) pane = { id: entry };
    else if (entry && typeof entry === 'object' && typeof (entry as AgentPane).id === 'string') {
      const candidate = entry as AgentPane;
      pane = { id: candidate.id };
      if (candidate.spec && typeof candidate.spec.program === 'string') pane.spec = candidate.spec;
      if (candidate.exited) pane.exited = true;
    }
    if (!pane || seen.has(pane.id)) continue;
    seen.add(pane.id);
    panes.push(pane);
  }
  return panes;
}

export function visiblePaneCount(tab: { panes?: AgentPane[] }): number {
  return 1 + (tab.panes?.length ?? 0);
}

export function hasFreePaneSlot(tab: { panes?: AgentPane[] }, max = MAX_VISIBLE_PANES): boolean {
  return visiblePaneCount(tab) < max;
}

export function targetKey(target: AgentTarget): string {
  return target.paneId ? `${target.tabId}::${target.paneId}` : target.tabId;
}

export function findAgentTarget(
  tabs: readonly TargetSource[],
  run: string,
  callsign: string,
): AgentTarget | null {
  for (const tab of tabs) {
    if (tab.runId === run && tab.callsign === callsign) return { tabId: tab.id, paneId: null };
    for (const pane of tab.panes ?? []) {
      if (pane.spec?.runId === run && pane.spec.callsign === callsign) {
        return { tabId: tab.id, paneId: pane.id };
      }
    }
  }
  return null;
}

export interface RunTarget extends AgentTarget {
  callsign: string;
}

export function listRunTargets(tabs: readonly TargetSource[], run: string): RunTarget[] {
  const targets: RunTarget[] = [];
  for (const tab of tabs) {
    if (tab.runId === run && tab.callsign) {
      targets.push({ tabId: tab.id, paneId: null, callsign: tab.callsign });
    }
    for (const pane of tab.panes ?? []) {
      if (pane.spec?.runId === run && pane.spec.callsign) {
        targets.push({ tabId: tab.id, paneId: pane.id, callsign: pane.spec.callsign });
      }
    }
  }
  return targets;
}

export interface GridSlot {
  col: number;
  row: number;
  rowSpan: number;
}

export interface PaneGrid {
  cols: number;
  rows: number;
  slots: GridSlot[];
}

export function paneGrid(count: number): PaneGrid {
  if (count <= 1) return { cols: 1, rows: 1, slots: [{ col: 1, row: 1, rowSpan: 1 }] };
  if (count === 2) {
    return {
      cols: 2,
      rows: 1,
      slots: [
        { col: 1, row: 1, rowSpan: 1 },
        { col: 2, row: 1, rowSpan: 1 },
      ],
    };
  }
  if (count === 3) {
    return {
      cols: 2,
      rows: 2,
      slots: [
        { col: 1, row: 1, rowSpan: 2 },
        { col: 2, row: 1, rowSpan: 1 },
        { col: 2, row: 2, rowSpan: 1 },
      ],
    };
  }
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const slots: GridSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    slots.push({ col: (i % cols) + 1, row: Math.floor(i / cols) + 1, rowSpan: 1 });
  }
  return { cols, rows, slots };
}
