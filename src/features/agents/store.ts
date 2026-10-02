import { create } from 'zustand';
import { killAgentSession } from './sessions';

export interface AgentTab {
  id: string;
  repoPath: string;
  name: string;
  program: string;
  args: string[];
  commandId?: string;
  color?: string;
  icon?: string;
}

export interface AgentLaunch {
  name: string;
  program: string;
  args?: string[];
  commandId?: string;
  color?: string;
  icon?: string;
}

function sameLaunch(a: Pick<AgentTab, 'program' | 'args' | 'commandId'>, b: AgentLaunch): boolean {
  if (a.commandId && b.commandId) return a.commandId === b.commandId;
  if (a.program !== b.program) return false;
  const argsA = a.args ?? [];
  const argsB = b.args ?? [];
  return argsA.length === argsB.length && argsA.every((arg, i) => arg === argsB[i]);
}

interface AgentsState {
  tabs: AgentTab[];
  activeId: string | null;
  openAgent: (repoPath: string, launch: AgentLaunch) => string;
  focusOrOpenAgent: (repoPath: string, launch: AgentLaunch) => string;
  cycleAgent: (repoPath: string, direction: 1 | -1) => void;
  jumpToAgent: (repoPath: string, index: number) => void;
  closeAgent: (id: string) => void;
  setActive: (id: string) => void;
  closeAllForRepo: (repoPath: string) => void;
}

export const agentTabAction = {
  next: () => {},
  prev: () => {},
  jump: (_index: number) => {},
};

export const useAgents = create<AgentsState>((set, get) => ({
  tabs: [],
  activeId: null,
  openAgent: (repoPath, launch) => {
    const id = crypto.randomUUID();
    set((s) => ({
      tabs: [
        ...s.tabs,
        {
          id,
          repoPath,
          name: launch.name,
          program: launch.program,
          args: launch.args ?? [],
          commandId: launch.commandId,
          color: launch.color,
          icon: launch.icon,
        },
      ],
      activeId: id,
    }));
    return id;
  },
  focusOrOpenAgent: (repoPath, launch) => {
    const existing = get().tabs.find((t) => t.repoPath === repoPath && sameLaunch(t, launch));
    if (existing) {
      set({ activeId: existing.id });
      return existing.id;
    }
    return get().openAgent(repoPath, launch);
  },
  cycleAgent: (repoPath, direction) => {
    const tabs = get().tabs.filter((t) => t.repoPath === repoPath);
    if (tabs.length < 2) return;
    const activeId = get().activeId;
    const current = Math.max(
      0,
      tabs.findIndex((t) => t.id === activeId),
    );
    const next = tabs[(current + direction + tabs.length) % tabs.length];
    set({ activeId: next.id });
  },
  jumpToAgent: (repoPath, index) => {
    const tabs = get().tabs.filter((t) => t.repoPath === repoPath);
    const target = tabs[index];
    if (target) set({ activeId: target.id });
  },
  closeAgent: (id) => {
    killAgentSession(id);
    set((s) => {
      const tabs = s.tabs.filter((t) => t.id !== id);
      const activeId =
        s.activeId === id ? (tabs.length > 0 ? tabs[tabs.length - 1].id : null) : s.activeId;
      return { tabs, activeId };
    });
  },
  setActive: (activeId) => set({ activeId }),
  closeAllForRepo: (repoPath) => {
    const ids = get()
      .tabs.filter((t) => t.repoPath === repoPath)
      .map((t) => t.id);
    ids.forEach(killAgentSession);
    set((s) => {
      const tabs = s.tabs.filter((t) => t.repoPath !== repoPath);
      const activeId =
        s.activeId && tabs.some((t) => t.id === s.activeId)
          ? s.activeId
          : (tabs[tabs.length - 1]?.id ?? null);
      return { tabs, activeId };
    });
  },
}));
