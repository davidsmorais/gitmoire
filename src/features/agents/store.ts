import { create } from 'zustand';
import { killAgentSession } from './sessions';

export interface AgentTab {
  id: string;
  repoPath: string;
  name: string;
  program: string;
  args: string[];
}

export interface AgentLaunch {
  name: string;
  program: string;
  args?: string[];
}

interface AgentsState {
  tabs: AgentTab[];
  activeId: string | null;
  openAgent: (repoPath: string, launch: AgentLaunch) => string;
  closeAgent: (id: string) => void;
  setActive: (id: string) => void;
  closeAllForRepo: (repoPath: string) => void;
}

export const useAgents = create<AgentsState>((set, get) => ({
  tabs: [],
  activeId: null,
  openAgent: (repoPath, launch) => {
    const id = crypto.randomUUID();
    set((s) => ({
      tabs: [
        ...s.tabs,
        { id, repoPath, name: launch.name, program: launch.program, args: launch.args ?? [] },
      ],
      activeId: id,
    }));
    return id;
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
