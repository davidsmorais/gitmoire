import { create } from 'zustand';
import {
  killTerminalPane,
  paneKeyFor,
  stageTerminalSpawn,
  type TerminalSpawnRequest,
} from './sessions';
import { useClosedTabs } from '@/features/ui/closedTabs';

export interface DockPaneSpawnInfo {
  program: string;
  cwd: string;
}

interface TerminalDockState {
  panesByRepo: Record<string, string[]>;
  activePaneByRepo: Record<string, string>;
  spawnByPane: Record<string, DockPaneSpawnInfo>;
  ensureRepo: (repoPath: string) => void;
  addPane: (repoPath: string, spawn?: TerminalSpawnRequest) => string;
  closePane: (repoPath: string, paneId: string) => void;
  setActivePane: (repoPath: string, paneId: string) => void;
}

export function dockPaneLabel(index: number, info?: DockPaneSpawnInfo): string {
  const program = info?.program
    ? info.program.split(/[\\/]/).filter(Boolean).pop()
    : undefined;
  return program ? `Terminal ${index + 1} · ${program}` : `Terminal ${index + 1}`;
}

export const useTerminalDock = create<TerminalDockState>()((set, get) => ({
  panesByRepo: {},
  activePaneByRepo: {},
  spawnByPane: {},
  ensureRepo: (repoPath) =>
    set((s) => {
      const panes = s.panesByRepo[repoPath];
      if (panes && panes.length > 0) return s;
      return {
        panesByRepo: { ...s.panesByRepo, [repoPath]: ['main'] },
        activePaneByRepo: { ...s.activePaneByRepo, [repoPath]: 'main' },
      };
    }),
  addPane: (repoPath, spawn) => {
    const id = `pane-${crypto.randomUUID().slice(0, 8)}`;
    if (spawn) stageTerminalSpawn(repoPath, id, spawn);
    set((s) => ({
      panesByRepo: {
        ...s.panesByRepo,
        [repoPath]: [...(s.panesByRepo[repoPath] ?? []), id],
      },
      activePaneByRepo: { ...s.activePaneByRepo, [repoPath]: id },
      spawnByPane: spawn
        ? {
            ...s.spawnByPane,
            [paneKeyFor(repoPath, id)]: { program: spawn.program, cwd: spawn.cwd },
          }
        : s.spawnByPane,
    }));
    return id;
  },
  closePane: (repoPath, paneId) => {
    const current = get().panesByRepo[repoPath] ?? [];
    const index = current.indexOf(paneId);
    if (index >= 0) {
      useClosedTabs.getState().push({
        kind: 'dockTerminal',
        repoPath,
        spawn: get().spawnByPane[paneKeyFor(repoPath, paneId)] ?? null,
        index,
      });
    }
    killTerminalPane(repoPath, paneId);
    const key = paneKeyFor(repoPath, paneId);
    set((s) => {
      const current = s.panesByRepo[repoPath] ?? [];
      if (!current.includes(paneId)) return s;
      const next = current.filter((p) => p !== paneId);
      const panesByRepo = { ...s.panesByRepo, [repoPath]: next };
      const activePaneByRepo = { ...s.activePaneByRepo };
      if (activePaneByRepo[repoPath] === paneId) {
        const fallback = next[next.length - 1];
        if (fallback) activePaneByRepo[repoPath] = fallback;
        else delete activePaneByRepo[repoPath];
      }
      const spawnByPane = { ...s.spawnByPane };
      delete spawnByPane[key];
      return { panesByRepo, activePaneByRepo, spawnByPane };
    });
  },
  setActivePane: (repoPath, paneId) =>
    set((s) => {
      if (!(s.panesByRepo[repoPath] ?? []).includes(paneId)) return s;
      if (s.activePaneByRepo[repoPath] === paneId) return s;
      return {
        activePaneByRepo: { ...s.activePaneByRepo, [repoPath]: paneId },
      };
    }),
}));
