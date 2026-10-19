import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CliAgentInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { killAgentSession } from './sessions';
import { sanitizeWizardAvatar } from './wizard/sanitize';
import type { WizardAvatar } from './wizard/types';

export interface AgentTab {
  id: string;
  repoPath: string;
  name: string;
  program: string;
  args: string[];
  commandId?: string;
  color?: string;
  icon?: string;
  avatar?: WizardAvatar;
  needsAttention?: boolean;
  initialPrompt?: string;
}

export interface AgentLaunch {
  name: string;
  program: string;
  args?: string[];
  commandId?: string;
  color?: string;
  icon?: string;
  avatar?: WizardAvatar;
  initialPrompt?: string;
}

export interface AgentRecent {
  name: string;
  program: string;
  args: string[];
  commandId?: string;
  color?: string;
  icon?: string;
  avatar?: WizardAvatar;
  repoPath: string;
  closedAt: number;
}

const RECENT_MAX = 12;

function sameLaunch(a: Pick<AgentTab, 'program' | 'args' | 'commandId'>, b: AgentLaunch): boolean {
  if (a.commandId && b.commandId) return a.commandId === b.commandId;
  if (a.program !== b.program) return false;
  const argsA = a.args ?? [];
  const argsB = b.args ?? [];
  return argsA.length === argsB.length && argsA.every((arg, i) => arg === argsB[i]);
}

function pushRecent(recents: AgentRecent[], tab: Pick<AgentTab, 'name' | 'program' | 'args' | 'commandId' | 'color' | 'icon' | 'avatar' | 'repoPath'>): AgentRecent[] {
  const entry: AgentRecent = {
    name: tab.name,
    program: tab.program,
    args: tab.args ?? [],
    commandId: tab.commandId,
    color: tab.color,
    icon: tab.icon,
    repoPath: tab.repoPath,
    closedAt: Date.now(),
  };
  if (tab.avatar) entry.avatar = tab.avatar;
  const filtered = recents.filter(
    (r) =>
      !(
        r.repoPath === entry.repoPath &&
        r.program === entry.program &&
        r.commandId === entry.commandId &&
        r.args.join('\u0000') === entry.args.join('\u0000')
      ),
  );
  return [entry, ...filtered].slice(0, RECENT_MAX);
}

export function sanitizeRecentAvatars(value: unknown): AgentRecent[] {
  if (!Array.isArray(value)) return [];
  return (value as AgentRecent[]).map((recent) => {
    if (!recent || typeof recent !== 'object' || !('avatar' in recent)) return recent;
    const { avatar, ...rest } = recent;
    const clean = sanitizeWizardAvatar(avatar);
    return clean ? { ...rest, avatar: clean } : rest;
  });
}

interface AgentsState {
  tabs: AgentTab[];
  activeId: string | null;
  detected: CliAgentInfo[];
  detectedAt: number | null;
  detecting: boolean;
  recents: AgentRecent[];
  openPanes: Record<string, boolean>;
  openAgent: (repoPath: string, launch: AgentLaunch) => string;
  focusOrOpenAgent: (repoPath: string, launch: AgentLaunch) => string;
  cycleAgent: (repoPath: string, direction: 1 | -1) => void;
  jumpToAgent: (repoPath: string, index: number) => void;
  closeAgent: (id: string) => void;
  closeActiveAgent: (repoPath: string) => boolean;
  setActive: (id: string) => void;
  closeAllForRepo: (repoPath: string) => void;
  markNeedsAttention: (id: string) => void;
  ensureDetected: () => Promise<CliAgentInfo[]>;
  refreshDetected: () => Promise<CliAgentInfo[]>;
  setPaneOpen: (repoPath: string, open: boolean) => void;
  togglePane: (repoPath: string) => boolean;
  resumeRecent: (repoPath: string, recent: AgentRecent) => string;
  consumeInitialPrompt: (id: string) => string | null;
}

export const agentTabAction = {
  next: () => {},
  prev: () => {},
  jump: (_index: number) => {},
};

let detectFlight: Promise<CliAgentInfo[]> | null = null;

export const useAgents = create<AgentsState>()(
  persist(
    (set, get) => ({
      tabs: [],
      activeId: null,
      detected: [],
      detectedAt: null,
      detecting: false,
      recents: [],
      openPanes: {},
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
              ...(launch.avatar ? { avatar: launch.avatar } : {}),
              needsAttention: false,
              initialPrompt: launch.initialPrompt,
            },
          ],
          activeId: id,
          openPanes: { ...s.openPanes, [repoPath]: true },
        }));
        return id;
      },
      focusOrOpenAgent: (repoPath, launch) => {
        const existing = get().tabs.find((t) => t.repoPath === repoPath && sameLaunch(t, launch));
        if (existing) {
          set((s) => ({
            activeId: existing.id,
            tabs: s.tabs.map((t) => (t.id === existing.id ? { ...t, needsAttention: false } : t)),
            openPanes: { ...s.openPanes, [repoPath]: true },
          }));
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
        set((s) => ({
          activeId: next.id,
          tabs: s.tabs.map((t) => (t.id === next.id ? { ...t, needsAttention: false } : t)),
        }));
      },
      jumpToAgent: (repoPath, index) => {
        const tabs = get().tabs.filter((t) => t.repoPath === repoPath);
        const target = tabs[index];
        if (target)
          set((s) => ({
            activeId: target.id,
            tabs: s.tabs.map((t) => (t.id === target.id ? { ...t, needsAttention: false } : t)),
          }));
      },
      closeAgent: (id) => {
        const tab = get().tabs.find((t) => t.id === id);
        killAgentSession(id);
        set((s) => {
          const tabs = s.tabs.filter((t) => t.id !== id);
          const activeId =
            s.activeId === id ? (tabs.length > 0 ? tabs[tabs.length - 1].id : null) : s.activeId;
          const recents = tab ? pushRecent(s.recents, tab) : s.recents;
          return { tabs, activeId, recents };
        });
      },
      closeActiveAgent: (repoPath) => {
        const s = get();
        const active = s.tabs.find((t) => t.id === s.activeId && t.repoPath === repoPath);
        const target = active ?? s.tabs.filter((t) => t.repoPath === repoPath).at(-1);
        if (!target) return false;
        get().closeAgent(target.id);
        return true;
      },
      setActive: (activeId) =>
        set((s) => ({
          activeId,
          tabs: s.tabs.map((t) => (t.id === activeId ? { ...t, needsAttention: false } : t)),
        })),
      closeAllForRepo: (repoPath) => {
        const tabs = get().tabs.filter((t) => t.repoPath === repoPath);
        tabs.forEach((t) => killAgentSession(t.id));
        set((s) => {
          const remaining = s.tabs.filter((t) => t.repoPath !== repoPath);
          let recents = s.recents;
          for (const tab of tabs) recents = pushRecent(recents, tab);
          const activeId =
            s.activeId && remaining.some((t) => t.id === s.activeId)
              ? s.activeId
              : (remaining[remaining.length - 1]?.id ?? null);
          return { tabs: remaining, activeId, recents };
        });
      },
      markNeedsAttention: (id) =>
        set((s) => {
          if (s.activeId === id) return s;
          const tab = s.tabs.find((t) => t.id === id);
          if (!tab || tab.needsAttention) return s;
          return { tabs: s.tabs.map((t) => (t.id === id ? { ...t, needsAttention: true } : t)) };
        }),
      ensureDetected: () => {
        const s = get();
        if (s.detectedAt !== null) return Promise.resolve(s.detected);
        return get().refreshDetected();
      },
      refreshDetected: () => {
        if (detectFlight) return detectFlight;
        set({ detecting: true });
        detectFlight = ipc
          .aiCliDetect()
          .then((found) => {
            set({ detected: found, detectedAt: Date.now(), detecting: false });
            return found;
          })
          .catch(() => {
            set({ detecting: false });
            return get().detected;
          })
          .finally(() => {
            detectFlight = null;
          });
        return detectFlight;
      },
      setPaneOpen: (repoPath, open) =>
        set((s) => ({ openPanes: { ...s.openPanes, [repoPath]: open } })),
      togglePane: (repoPath) => {
        const next = !get().openPanes[repoPath];
        set((s) => ({ openPanes: { ...s.openPanes, [repoPath]: next } }));
        return next;
      },
      resumeRecent: (repoPath, recent) =>
        get().focusOrOpenAgent(repoPath, {
          name: recent.name,
          program: recent.program,
          args: recent.args,
          commandId: recent.commandId,
          color: recent.color,
          icon: recent.icon,
          ...(recent.avatar ? { avatar: recent.avatar } : {}),
        }),
      consumeInitialPrompt: (id) => {
        const tab = get().tabs.find((t) => t.id === id);
        const prompt = tab?.initialPrompt?.trim() ? tab.initialPrompt : null;
        if (prompt) {
          set((s) => ({
            tabs: s.tabs.map((t) => (t.id === id ? { ...t, initialPrompt: undefined } : t)),
          }));
        }
        return prompt;
      },
    }),
    {
      name: 'gitmoire-agents',
      partialize: (s) => ({ recents: s.recents }) as AgentsState,
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<AgentsState>),
        recents: sanitizeRecentAvatars((persisted as Partial<AgentsState> | undefined)?.recents),
        tabs: [],
        activeId: null,
        detected: [],
        detectedAt: null,
        detecting: false,
        openPanes: {},
      }),
    },
  ),
);
