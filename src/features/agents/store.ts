import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CliAgentInfo, CliSessionInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { agentPaneKey, killAgentSession } from './sessions';
import { sanitizeWizardAvatar } from './wizard/sanitize';
import type { WizardAvatar } from './wizard/types';
import {
  SIDEBAR_SECTION_IDS,
  moveSectionInOrder,
  moveSectionSides,
  moveSectionToEnd,
  oppositeSide,
  sanitizeGitSectionHeights,
  sanitizeHiddenSections,
  sanitizeSectionHeights,
  sanitizeSectionOrder,
  sanitizeSectionSides,
  sectionSide,
  type AgentsInventorySection,
  type GitSectionHeights,
  type GitSubSection,
  type SectionHeights,
  type SectionPlacement,
  type SectionSides,
  type SidebarSide,
} from './sidebarLayout';
import { hasFreePaneSlot, normalizePanes, type AgentPane } from './panes';
import { useClosedTabs } from '@/features/ui/closedTabs';

export type AgentSessionStatus = 'running' | 'attention' | 'exited';

export function sanitizeHiddenAgents(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(
      value.filter(
        (id): id is string => typeof id === 'string' && /^[a-z0-9-]{1,32}$/.test(id),
      ),
    ),
  );
}

export const AGENTS_NEW_TAB_COMMAND_ID = 'builtin:newtab';

export function isNewTabPage(tab: Pick<AgentTab, 'commandId'>): boolean {
  return tab.commandId === AGENTS_NEW_TAB_COMMAND_ID;
}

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
  status: AgentSessionStatus;
  initialPrompt?: string;
  callsign?: string;
  runId?: string;
  sessionId?: string;
  env?: Record<string, string>;
  orchestrated?: boolean;
  customName?: string;
  autoTitle?: string;
  archived?: boolean;
  panes?: AgentPane[];
}

export function displayTitle(tab: { customName?: string; autoTitle?: string; name: string }): string {
  return tab.customName || tab.autoTitle || tab.name;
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
  callsign?: string;
  runId?: string;
  sessionId?: string;
  env?: Record<string, string>;
  orchestrated?: boolean;
  customName?: string;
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
  sessionId?: string;
  customName?: string;
  archived?: boolean;
}

const RECENT_MAX = 50;

export type { AgentsInventorySection } from './sidebarLayout';
export const AGENTS_INVENTORY_SECTIONS = SIDEBAR_SECTION_IDS;

function sameLaunch(a: Pick<AgentTab, 'program' | 'args' | 'commandId' | 'sessionId'>, b: AgentLaunch): boolean {
  if ((a.sessionId ?? null) !== (b.sessionId ?? null)) return false;
  if (a.commandId && b.commandId) return a.commandId === b.commandId;
  if (a.program !== b.program) return false;
  const argsA = a.args ?? [];
  const argsB = b.args ?? [];
  return argsA.length === argsB.length && argsA.every((arg, i) => arg === argsB[i]);
}

function launchIdentity(
  repoPath: string,
  id: string,
  launch: AgentLaunch,
): { callsign: string; runId: string; env: Record<string, string> } {
  const suffix = id.replace(/-/g, '').slice(0, 8);
  const callsign = launch.callsign ?? `agent-${suffix}`;
  const runId = launch.runId ?? `local-${suffix}`;
  return {
    callsign,
    runId,
    env: {
      ...(launch.env ?? {}),
      GITMOIRE_AGENT: callsign,
      GITMOIRE_RUN: runId,
      GITMOIRE_REPO: repoPath,
    },
  };
}

function tabFromLaunch(repoPath: string, id: string, launch: AgentLaunch): AgentTab {
  const identity = launchIdentity(repoPath, id, launch);
  return {
    id,
    repoPath,
    name: launch.name,
    program: launch.program,
    args: launch.args ?? [],
    commandId: launch.commandId,
    color: launch.color,
    icon: launch.icon,
    status: 'running',
    initialPrompt: launch.initialPrompt,
    callsign: identity.callsign,
    runId: identity.runId,
    ...(launch.avatar ? { avatar: launch.avatar } : {}),
    ...(launch.sessionId ? { sessionId: launch.sessionId } : {}),
    env: identity.env,
    ...(launch.orchestrated ? { orchestrated: true } : {}),
    ...(launch.customName ? { customName: launch.customName } : {}),
  };
}

function paneAsTab(pane: AgentPane, parent: AgentTab): AgentTab | null {
  const spec = pane.spec;
  if (!spec) return null;
  return {
    id: pane.id,
    repoPath: spec.cwd,
    name: spec.name,
    program: spec.program,
    args: spec.args,
    commandId: spec.commandId,
    color: spec.color,
    icon: spec.icon,
    avatar: spec.avatar,
    status: parent.status,
  };
}

function recentFromTab(tab: AgentTab, archived = false): AgentRecent {
  const entry: AgentRecent = {
    name: displayTitle(tab),
    program: tab.program,
    args: tab.args ?? [],
    commandId: tab.commandId,
    color: tab.color,
    icon: tab.icon,
    repoPath: tab.repoPath,
    closedAt: Date.now(),
  };
  if (tab.avatar) entry.avatar = tab.avatar;
  if (tab.sessionId) entry.sessionId = tab.sessionId;
  if (tab.customName) entry.customName = tab.customName;
  if (archived) entry.archived = true;
  return entry;
}

function pushRecent(recents: AgentRecent[], tab: AgentTab, archived = false): AgentRecent[] {
  return [recentFromTab(tab, archived), ...recents].slice(0, RECENT_MAX);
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
  launchPath: string | null;
  repoNavPaths: string[];
  setRepoNavPaths: (paths: string[]) => void;
  detected: CliAgentInfo[];
  detectedAt: number | null;
  detecting: boolean;
  recents: AgentRecent[];
  openAgent: (repoPath: string, launch: AgentLaunch) => string;
  openNewTabPage: (options?: { repoPath?: string; afterId?: string }) => string;
  replaceTab: (tabId: string, repoPath: string, launch: AgentLaunch) => string;
  focusOrOpenAgent: (repoPath: string, launch: AgentLaunch) => string;
  cycleAgent: (direction: 1 | -1) => void;
  jumpToAgent: (index: number) => void;
  closeAgent: (id: string) => void;
  archiveAgent: (id: string) => void;
  renameAgent: (id: string, name: string | null) => void;
  setAutoTitle: (id: string, title: string) => void;
  splitAgent: (id: string) => string | null;
  openAgentPane: (tabId: string, repoPath: string, launch: AgentLaunch) => string | null;
  closeAgentPane: (id: string, paneId: string) => void;
  markPaneExited: (id: string, paneId: string) => void;
  renameRecent: (closedAt: number, name: string | null) => void;
  setRecentArchived: (closedAt: number, archived: boolean) => void;
  closeActiveAgent: () => boolean;
  setActive: (id: string) => void;
  closeAllForRepo: (repoPath: string) => void;
  markNeedsAttention: (id: string) => void;
  markExited: (id: string) => void;
  ensureDetected: () => Promise<CliAgentInfo[]>;
  refreshDetected: () => Promise<CliAgentInfo[]>;
  resumeRecent: (repoPath: string, recent: AgentRecent) => string;
  resumeRecentSession: (
    repoPath: string,
    recent: AgentRecent,
    session: CliSessionInfo,
  ) => string;
  consumeInitialPrompt: (id: string, paneId?: string | null) => string | null;
  setLaunchPath: (path: string | null) => void;
  remapRepoPath: (from: string, to: string) => void;
  ensureLaunchPath: (path: string | undefined) => void;
  hiddenInventoryPaths: string[];
  hiddenAgents: string[];
  hideAgent: (id: string) => void;
  unhideAgent: (id: string) => void;
  collapsedInventoryRepos: Record<string, boolean>;
  inventorySections: Partial<Record<AgentsInventorySection, boolean>>;
  hideInventoryPath: (path: string) => void;
  unhideInventoryPath: (path: string) => void;
  toggleInventoryRepoCollapsed: (mainPath: string) => void;
  setInventorySection: (id: AgentsInventorySection, open: boolean) => void;
  sectionHeights: SectionHeights;
  hiddenSections: AgentsInventorySection[];
  setSectionHeights: (heights: SectionHeights) => void;
  resetSectionHeights: () => void;
  resetHiddenSections: () => void;
  setSectionHidden: (id: AgentsInventorySection, hidden: boolean) => void;
  rightSidebarOpen: boolean;
  sectionSides: SectionSides;
  setRightSidebarOpen: (open: boolean) => void;
  toggleRightSidebar: () => void;
  setSectionSide: (id: AgentsInventorySection, side: SidebarSide) => void;
  moveSectionToOtherSide: (id: AgentsInventorySection) => void;
  resetSectionSides: () => void;
  sectionOrder: AgentsInventorySection[];
  setSectionOrder: (order: AgentsInventorySection[]) => void;
  reorderSection: (id: AgentsInventorySection, targetId: AgentsInventorySection, placement: SectionPlacement) => void;
  dropSectionOnSide: (id: AgentsInventorySection, side: SidebarSide) => void;
  resetSectionOrder: () => void;
  gitSections: Partial<Record<GitSubSection, boolean>>;
  gitSectionHeights: GitSectionHeights;
  setGitSection: (id: GitSubSection, open: boolean) => void;
  setGitSectionHeights: (heights: GitSectionHeights) => void;
  resetGitSectionHeights: () => void;
}

export type { GitSubSection, SidebarSide } from './sidebarLayout';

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
      launchPath: null,
      repoNavPaths: [],
      setRepoNavPaths: (repoNavPaths) => set({ repoNavPaths }),
      detected: [],
      detectedAt: null,
      detecting: false,
      recents: [],
      hiddenInventoryPaths: [],
      hiddenAgents: [],
      collapsedInventoryRepos: {},
      inventorySections: {},
      sectionHeights: {},
      hiddenSections: [],
      rightSidebarOpen: false,
      sectionSides: {},
      gitSections: {},
      gitSectionHeights: {},
      setRightSidebarOpen: (rightSidebarOpen) => set({ rightSidebarOpen }),
      toggleRightSidebar: () => set((s) => ({ rightSidebarOpen: !s.rightSidebarOpen })),
      setSectionSide: (id, side) =>
        set((s) => ({
          sectionSides: moveSectionSides(s.sectionSides, id, side),
          hiddenSections: s.hiddenSections.filter((x) => x !== id),
          inventorySections: { ...s.inventorySections, [id]: true },
          rightSidebarOpen: side === 'right' ? true : s.rightSidebarOpen,
        })),
      moveSectionToOtherSide: (id) => {
        const s = get();
        get().setSectionSide(id, oppositeSide(sectionSide(s.sectionSides, id)));
      },
      resetSectionSides: () => set({ sectionSides: {} }),
      sectionOrder: [],
      setSectionOrder: (sectionOrder) => set({ sectionOrder }),
      reorderSection: (id, targetId, placement) =>
        set((s) => {
          if (id === targetId) return s;
          const targetSide = sectionSide(s.sectionSides, targetId);
          const sideChanged = sectionSide(s.sectionSides, id) !== targetSide;
          return {
            sectionOrder: moveSectionInOrder(s.sectionOrder, id, targetId, placement),
            ...(sideChanged
              ? {
                  sectionSides: moveSectionSides(s.sectionSides, id, targetSide),
                  hiddenSections: s.hiddenSections.filter((x) => x !== id),
                  inventorySections: { ...s.inventorySections, [id]: true },
                  rightSidebarOpen: targetSide === 'right' ? true : s.rightSidebarOpen,
                }
              : {}),
          };
        }),
      dropSectionOnSide: (id, side) =>
        set((s) => {
          if (sectionSide(s.sectionSides, id) === side) return s;
          return {
            sectionOrder: moveSectionToEnd(s.sectionOrder, id),
            sectionSides: moveSectionSides(s.sectionSides, id, side),
            hiddenSections: s.hiddenSections.filter((x) => x !== id),
            inventorySections: { ...s.inventorySections, [id]: true },
            rightSidebarOpen: side === 'right' ? true : s.rightSidebarOpen,
          };
        }),
      resetSectionOrder: () => set({ sectionOrder: [] }),
      setGitSection: (id, open) =>
        set((s) => ({ gitSections: { ...s.gitSections, [id]: open } })),
      setGitSectionHeights: (heights) =>
        set((s) => ({ gitSectionHeights: { ...s.gitSectionHeights, ...heights } })),
      resetGitSectionHeights: () => set({ gitSectionHeights: {} }),
      setSectionHeights: (heights) =>
        set((s) => ({ sectionHeights: { ...s.sectionHeights, ...heights } })),
      resetSectionHeights: () => set({ sectionHeights: {} }),
      resetHiddenSections: () => set({ hiddenSections: [] }),
      setSectionHidden: (id, hidden) =>
        set((s) => {
          const has = s.hiddenSections.includes(id);
          if (hidden === has) return s;
          return { hiddenSections: hidden ? [...s.hiddenSections, id] : s.hiddenSections.filter((x) => x !== id) };
        }),
      hideInventoryPath: (path) =>
        set((s) =>
          s.hiddenInventoryPaths.includes(path)
            ? s
            : { hiddenInventoryPaths: [...s.hiddenInventoryPaths, path] },
        ),
      unhideInventoryPath: (path) =>
        set((s) => ({
          hiddenInventoryPaths: s.hiddenInventoryPaths.filter((p) => p !== path),
        })),
      hideAgent: (id) =>
        set((s) => (s.hiddenAgents.includes(id) ? s : { hiddenAgents: [...s.hiddenAgents, id] })),
      unhideAgent: (id) =>
        set((s) => ({ hiddenAgents: s.hiddenAgents.filter((agent) => agent !== id) })),
      toggleInventoryRepoCollapsed: (mainPath) =>
        set((s) => ({
          collapsedInventoryRepos: {
            ...s.collapsedInventoryRepos,
            [mainPath]: !s.collapsedInventoryRepos[mainPath],
          },
        })),
      setInventorySection: (id, open) =>
        set((s) => ({
          inventorySections: { ...s.inventorySections, [id]: open },
        })),
      ensureLaunchPath: (path) => {
        if (!path) return;
        set((s) => (s.launchPath ? s : { launchPath: path }));
      },
      setLaunchPath: (launchPath) => set({ launchPath }),
      remapRepoPath: (from, to) =>
        set((s) => ({
          launchPath: s.launchPath === from ? to : s.launchPath,
          recents: s.recents.map((recent) =>
            recent.repoPath === from ? { ...recent, repoPath: to } : recent,
          ),
        })),
      openAgent: (repoPath, launch) => {
        const id = crypto.randomUUID();
        set((s) => ({
          launchPath: repoPath,
          tabs: [...s.tabs, tabFromLaunch(repoPath, id, launch)],
          activeId: id,
        }));
        return id;
      },
      openNewTabPage: (options) => {
        const id = crypto.randomUUID();
        set((s) => {
          const repoPath = options?.repoPath ?? s.launchPath ?? '';
          const tab: AgentTab = {
            id,
            repoPath,
            name: 'New tab',
            program: '',
            args: [],
            commandId: AGENTS_NEW_TAB_COMMAND_ID,
            status: 'running',
            icon: '+',
          };
          const tabs = [...s.tabs];
          const index = options?.afterId ? tabs.findIndex((t) => t.id === options.afterId) : -1;
          if (index >= 0) tabs.splice(index + 1, 0, tab);
          else tabs.push(tab);
          return { launchPath: repoPath || s.launchPath, tabs, activeId: id };
        });
        return id;
      },
      replaceTab: (tabId, repoPath, launch) => {
        const id = crypto.randomUUID();
        set((s) => {
          const index = s.tabs.findIndex((t) => t.id === tabId);
          const tab = tabFromLaunch(repoPath, id, launch);
          const tabs = [...s.tabs];
          if (index >= 0) tabs.splice(index, 1, tab);
          else tabs.push(tab);
          return { launchPath: repoPath, tabs, activeId: id };
        });
        return id;
      },
      focusOrOpenAgent: (repoPath, launch) => {
        const existing = get().tabs.find((t) => t.repoPath === repoPath && sameLaunch(t, launch));
        if (existing) {
          set((s) => ({
            launchPath: repoPath,
            activeId: existing.id,
            tabs: s.tabs.map((t) =>
              t.id === existing.id ? { ...t, status: t.status === 'exited' ? 'exited' : 'running' } : t,
            ),
          }));
          return existing.id;
        }
        return get().openAgent(repoPath, launch);
      },
      cycleAgent: (direction) => {
        const tabs = get().tabs;
        if (tabs.length < 2) return;
        const activeId = get().activeId;
        const current = Math.max(
          0,
          tabs.findIndex((t) => t.id === activeId),
        );
        const next = tabs[(current + direction + tabs.length) % tabs.length];
        set((s) => ({
          activeId: next.id,
          tabs: s.tabs.map((t) =>
            t.id === next.id ? { ...t, status: t.status === 'exited' ? 'exited' : 'running' } : t,
          ),
        }));
      },
      jumpToAgent: (index) => {
        const tabs = get().tabs;
        const target = tabs[index];
        if (!target) return;
        set((s) => ({
          activeId: target.id,
          tabs: s.tabs.map((t) =>
            t.id === target.id ? { ...t, status: t.status === 'exited' ? 'exited' : 'running' } : t,
          ),
        }));
      },
      closeAgent: (id) => {
        const tab = get().tabs.find((t) => t.id === id);
        if (tab) for (const pane of tab.panes ?? []) killAgentSession(agentPaneKey(id, pane.id));
        killAgentSession(id);
        if (tab && !isNewTabPage(tab)) {
          useClosedTabs.getState().push({ kind: 'agent', recent: recentFromTab(tab) });
        }
        set((s) => {
          const tabs = s.tabs.filter((t) => t.id !== id);
          const activeId =
            s.activeId === id ? (tabs.length > 0 ? tabs[tabs.length - 1].id : null) : s.activeId;
          const recents = tab && !isNewTabPage(tab) ? pushRecent(s.recents, tab) : s.recents;
          return { tabs, activeId, recents };
        });
      },
      archiveAgent: (id) => {
        const tab = get().tabs.find((t) => t.id === id);
        if (tab) for (const pane of tab.panes ?? []) killAgentSession(agentPaneKey(id, pane.id));
        killAgentSession(id);
        set((s) => {
          const tabs = s.tabs.filter((t) => t.id !== id);
          const activeId =
            s.activeId === id ? (tabs.length > 0 ? tabs[tabs.length - 1].id : null) : s.activeId;
          const recents = tab && !isNewTabPage(tab) ? pushRecent(s.recents, tab, true) : s.recents;
          return { tabs, activeId, recents };
        });
      },
      renameAgent: (id, name) =>
        set((s) => ({
          tabs: s.tabs.map((t) => (t.id === id ? { ...t, customName: name?.trim() || undefined } : t)),
        })),
      setAutoTitle: (id, title) =>
        set((s) => {
          const tab = s.tabs.find((t) => t.id === id);
          if (!tab || tab.autoTitle === title) return s;
          return { tabs: s.tabs.map((t) => (t.id === id ? { ...t, autoTitle: title } : t)) };
        }),
      splitAgent: (id) => {
        const paneId = `pane-${crypto.randomUUID().slice(0, 8)}`;
        const tab = get().tabs.find((t) => t.id === id);
        if (!tab) return null;
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.id === id ? { ...t, panes: [...normalizePanes(t.panes), { id: paneId }] } : t,
          ),
        }));
        return paneId;
      },
      openAgentPane: (tabId, repoPath, launch) => {
        const tab = get().tabs.find((t) => t.id === tabId);
        if (!tab || !hasFreePaneSlot(tab)) return null;
        const paneId = `pane-${crypto.randomUUID().slice(0, 8)}`;
        const pane: AgentPane = {
          id: paneId,
          spec: {
            name: launch.name,
            program: launch.program,
            args: launch.args ?? [],
            cwd: repoPath,
            ...(launch.commandId ? { commandId: launch.commandId } : {}),
            ...(launch.color ? { color: launch.color } : {}),
            ...(launch.icon ? { icon: launch.icon } : {}),
            ...(launch.avatar ? { avatar: launch.avatar } : {}),
            ...(launch.callsign ? { callsign: launch.callsign } : {}),
            ...(launch.runId ? { runId: launch.runId } : {}),
            ...(launch.env ? { env: launch.env } : {}),
            ...(launch.initialPrompt ? { initialPrompt: launch.initialPrompt } : {}),
          },
        };
        set((s) => ({
          tabs: s.tabs.map((t) => (t.id === tabId ? { ...t, panes: [...(t.panes ?? []), pane] } : t)),
        }));
        return paneId;
      },
      closeAgentPane: (id, paneId) => {
        const tab = get().tabs.find((t) => t.id === id);
        const pane = tab?.panes?.find((p) => p.id === paneId);
        killAgentSession(agentPaneKey(id, paneId));
        if (tab && pane) {
          const recordedTab = paneAsTab(pane, tab);
          if (recordedTab) {
            useClosedTabs.getState().push({ kind: 'agent', recent: recentFromTab(recordedTab) });
          }
        }
        set((s) => {
          const recorded = tab && pane ? paneAsTab(pane, tab) : null;
          return {
            recents: recorded ? pushRecent(s.recents, recorded) : s.recents,
            tabs: s.tabs.map((t) =>
              t.id === id ? { ...t, panes: (t.panes ?? []).filter((p) => p.id !== paneId) } : t,
            ),
          };
        });
      },
      markPaneExited: (id, paneId) =>
        set((s) => ({
          tabs: s.tabs.map((t) =>
            t.id === id
              ? { ...t, panes: (t.panes ?? []).map((p) => (p.id === paneId ? { ...p, exited: true } : p)) }
              : t,
          ),
        })),
      renameRecent: (closedAt, name) =>
        set((s) => ({
          recents: s.recents.map((r) =>
            r.closedAt === closedAt ? { ...r, customName: name?.trim() || undefined } : r,
          ),
        })),
      setRecentArchived: (closedAt, archived) =>
        set((s) => ({
          recents: s.recents.map((r) => (r.closedAt === closedAt ? { ...r, archived } : r)),
        })),
      closeActiveAgent: () => {
        const id = get().activeId;
        if (!id) return false;
        get().closeAgent(id);
        return true;
      },
      setActive: (activeId) =>
        set((s) => ({
          activeId,
          tabs: s.tabs.map((t) =>
            t.id === activeId ? { ...t, status: t.status === 'exited' ? 'exited' : 'running' } : t,
          ),
        })),
      closeAllForRepo: (repoPath) => {
        const tabs = get().tabs.filter((t) => t.repoPath === repoPath);
        tabs.forEach((t) => {
          for (const pane of t.panes ?? []) killAgentSession(agentPaneKey(t.id, pane.id));
          killAgentSession(t.id);
          if (!isNewTabPage(t)) {
            useClosedTabs.getState().push({ kind: 'agent', recent: recentFromTab(t) });
          }
        });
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
          const tab = s.tabs.find((t) => t.id === id);
          if (!tab || tab.status === 'attention' || tab.status === 'exited') return s;
          return { tabs: s.tabs.map((t) => (t.id === id ? { ...t, status: 'attention' } : t)) };
        }),
      markExited: (id) =>
        set((s) => ({
          tabs: s.tabs.map((t) => (t.id === id ? { ...t, status: 'exited' } : t)),
        })),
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
      resumeRecent: (repoPath, recent) =>
        get().focusOrOpenAgent(repoPath, {
          name: recent.name,
          program: recent.program,
          args: recent.args,
          commandId: recent.commandId,
          color: recent.color,
          icon: recent.icon,
          ...(recent.avatar ? { avatar: recent.avatar } : {}),
          ...(recent.customName ? { customName: recent.customName } : {}),
        }),
      resumeRecentSession: (repoPath, recent, session) =>
        get().focusOrOpenAgent(repoPath, {
          name: recent.name,
          program: recent.program,
          args: session.resumeArgs,
          commandId: recent.commandId,
          color: recent.color,
          icon: recent.icon,
          ...(recent.avatar ? { avatar: recent.avatar } : {}),
          ...(recent.customName ? { customName: recent.customName } : {}),
          sessionId: session.id,
        }),
      consumeInitialPrompt: (id, paneId) => {
        const tab = get().tabs.find((t) => t.id === id);
        const source = paneId ? tab?.panes?.find((p) => p.id === paneId)?.spec : tab;
        const prompt = source?.initialPrompt ? source.initialPrompt : null;
        if (prompt) {
          set((s) => ({
            tabs: s.tabs.map((t) => {
              if (t.id !== id) return t;
              if (!paneId) return { ...t, initialPrompt: undefined };
              return {
                ...t,
                panes: (t.panes ?? []).map((p) =>
                  p.id === paneId && p.spec ? { ...p, spec: { ...p.spec, initialPrompt: undefined } } : p,
                ),
              };
            }),
          }));
        }
        return prompt;
      },
    }),
    {
      name: 'gitmoire-agents',
      partialize: (s) =>
        ({
          recents: s.recents,
          launchPath: s.launchPath,
          hiddenInventoryPaths: s.hiddenInventoryPaths,
          hiddenAgents: s.hiddenAgents,
          collapsedInventoryRepos: s.collapsedInventoryRepos,
          inventorySections: s.inventorySections,
          sectionHeights: s.sectionHeights,
          hiddenSections: s.hiddenSections,
          rightSidebarOpen: s.rightSidebarOpen,
          sectionSides: s.sectionSides,
          sectionOrder: s.sectionOrder,
          gitSections: s.gitSections,
          gitSectionHeights: s.gitSectionHeights,
        }) as AgentsState,
      merge: (persisted, current) => ({
        ...current,
        ...(persisted as Partial<AgentsState>),
        recents: sanitizeRecentAvatars((persisted as Partial<AgentsState> | undefined)?.recents),
        tabs: [],
        activeId: null,
        launchPath:
          (persisted as Partial<AgentsState> | undefined)?.launchPath ?? current.launchPath ?? null,
        repoNavPaths: [],
        hiddenInventoryPaths:
          (persisted as Partial<AgentsState> | undefined)?.hiddenInventoryPaths ?? [],
        hiddenAgents: sanitizeHiddenAgents((persisted as Partial<AgentsState> | undefined)?.hiddenAgents),
        collapsedInventoryRepos:
          (persisted as Partial<AgentsState> | undefined)?.collapsedInventoryRepos ?? {},
        inventorySections:
          (persisted as Partial<AgentsState> | undefined)?.inventorySections ?? {},
        sectionHeights: sanitizeSectionHeights((persisted as Partial<AgentsState> | undefined)?.sectionHeights),
        hiddenSections: sanitizeHiddenSections((persisted as Partial<AgentsState> | undefined)?.hiddenSections),
        rightSidebarOpen: (persisted as Partial<AgentsState> | undefined)?.rightSidebarOpen ?? false,
        sectionSides: sanitizeSectionSides((persisted as Partial<AgentsState> | undefined)?.sectionSides),
        sectionOrder: sanitizeSectionOrder((persisted as Partial<AgentsState> | undefined)?.sectionOrder),
        gitSections: (persisted as Partial<AgentsState> | undefined)?.gitSections ?? {},
        gitSectionHeights: sanitizeGitSectionHeights(
          (persisted as Partial<AgentsState> | undefined)?.gitSectionHeights,
        ),
        detected: [],
        detectedAt: null,
        detecting: false,
      }),
    },
  ),
);
