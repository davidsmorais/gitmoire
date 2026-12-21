import { create } from 'zustand';
import type { CenterTab, FileHistoryPreset } from './store';
import type { AgentRecent } from '@/features/agents/store';

export interface ClosedDockSpawn {
  program: string;
  cwd: string;
}

export type ClosedTabPayload =
  | {
      kind: 'center';
      repoPath: string | null;
      tab: CenterTab;
      index: number;
      preset: FileHistoryPreset | null;
    }
  | { kind: 'repo'; path: string; index: number }
  | { kind: 'dockTerminal'; repoPath: string; spawn: ClosedDockSpawn | null; index: number }
  | { kind: 'agent'; recent: AgentRecent };

export type ClosedTabEntry = ClosedTabPayload & { closedAt: number };

const MAX_CLOSED_TABS = 30;

function sameClosedTab(a: ClosedTabEntry, b: ClosedTabEntry): boolean {
  if (a.kind === 'center' && b.kind === 'center') {
    return a.tab.id === b.tab.id && a.repoPath === b.repoPath;
  }
  if (a.kind === 'repo' && b.kind === 'repo') return a.path === b.path;
  return false;
}

interface ClosedTabsState {
  entries: ClosedTabEntry[];
  contextRepoPath: string | null;
  setContextRepoPath: (path: string | null) => void;
  push: (payload: ClosedTabPayload) => void;
  take: (matches: (entry: ClosedTabEntry) => boolean) => ClosedTabEntry | null;
  clear: () => void;
}

export const useClosedTabs = create<ClosedTabsState>()((set, get) => ({
  entries: [],
  contextRepoPath: null,
  setContextRepoPath: (contextRepoPath) => set({ contextRepoPath }),
  push: (payload) => {
    const entry: ClosedTabEntry = { ...payload, closedAt: Date.now() };
    set((s) => {
      const rest = s.entries.filter((existing) => !sameClosedTab(existing, entry));
      return { entries: [entry, ...rest].slice(0, MAX_CLOSED_TABS) };
    });
  },
  take: (matches) => {
    const { entries } = get();
    const index = entries.findIndex(matches);
    if (index < 0) return null;
    const entry = entries[index];
    set({ entries: entries.filter((_, i) => i !== index) });
    return entry;
  },
  clear: () => set({ entries: [] }),
}));
