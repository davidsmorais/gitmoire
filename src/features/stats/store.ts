import { create } from 'zustand';
import {
  rangeSince,
  type AgentUsage,
  type Milestone,
  type RepoStats,
  type StatsProgress,
  type StatsQuery,
  type StatsRangePreset,
  type UserStats,
} from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';

export type StatsTab = 'global' | 'repo';

const errorMessage = (error: unknown): string => {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return String(error);
};

export const buildStatsQuery = (
  preset: StatsRangePreset,
  excludeMerges: boolean,
  nowSecs = Math.floor(Date.now() / 1000),
): StatsQuery => ({ since: rangeSince(preset, nowSecs), until: null, excludeMerges });

export const collectIdentityEmails = (configured: (string | null)[], aliases: string[]): string[] => {
  const seen = new Set<string>();
  for (const value of [...configured, ...aliases]) {
    const email = value?.trim().toLowerCase();
    if (email) seen.add(email);
  }
  return [...seen];
};

interface StatsState {
  tab: StatsTab;
  preset: StatsRangePreset;
  excludeMerges: boolean;
  repo: RepoStats | null;
  history: Milestone[];
  user: UserStats | null;
  agents: AgentUsage | null;
  progress: StatsProgress | null;
  indexingPath: string | null;
  loading: boolean;
  error: string | null;
  setTab: (tab: StatsTab) => void;
  setPreset: (preset: StatsRangePreset) => void;
  setExcludeMerges: (value: boolean) => void;
  setProgress: (progress: StatsProgress | null) => void;
  loadRepo: (path: string) => Promise<void>;
  loadUser: (currentRepoPath: string | null) => Promise<void>;
  loadAgents: () => Promise<void>;
  loadGlobal: (currentRepoPath: string | null) => Promise<void>;
  cancelIndexing: () => Promise<void>;
}

let repoSeq = 0;
let userSeq = 0;
let agentSeq = 0;

export const useStats = create<StatsState>((set, get) => ({
  tab: 'global',
  preset: 'all',
  excludeMerges: false,
  repo: null,
  history: [],
  user: null,
  agents: null,
  progress: null,
  indexingPath: null,
  loading: false,
  error: null,

  setTab: (tab) => set({ tab }),
  setPreset: (preset) => set({ preset }),
  setExcludeMerges: (excludeMerges) => set({ excludeMerges }),
  setProgress: (progress) => set({ progress }),

  loadRepo: async (path) => {
    const mine = ++repoSeq;
    const { preset, excludeMerges } = get();
    const query = buildStatsQuery(preset, excludeMerges);
    set({ loading: true, error: null });
    try {
      const cached = await ipc.statsRepo(path, query);
      if (repoSeq !== mine) return;
      set({ repo: cached, loading: false });
      set({ indexingPath: path });
      const outcome = await ipc.statsIndex(path);
      if (repoSeq !== mine) return;
      const [fresh, history] = await Promise.all([
        outcome.upToDate && !outcome.rebuilt ? Promise.resolve(cached) : ipc.statsRepo(path, query),
        ipc.statsHistory(path),
      ]);
      if (repoSeq !== mine) return;
      set({ repo: fresh, history, indexingPath: null, progress: null });
    } catch (error) {
      if (repoSeq !== mine) return;
      set({ error: errorMessage(error), loading: false, indexingPath: null, progress: null });
    }
  },

  loadUser: async (currentRepoPath) => {
    const mine = ++userSeq;
    const { preset, excludeMerges } = get();
    const query = buildStatsQuery(preset, excludeMerges);
    set({ loading: true, error: null });
    try {
      const recents = await ipc.recentRepositories();
      const paths = [...new Set([...(currentRepoPath ? [currentRepoPath] : []), ...recents.map((r) => r.path)])];
      const [globalEmail, repoEmail] = await Promise.all([
        ipc.configGet(null, 'user.email'),
        currentRepoPath ? ipc.configGet(currentRepoPath, 'user.email') : Promise.resolve(null),
      ]);
      const emails = collectIdentityEmails([globalEmail, repoEmail], useSettings.getState().statsAliases);
      const cached = await ipc.statsUser(paths, emails, query);
      if (userSeq !== mine) return;
      set({ user: cached, loading: false });
      for (const path of cached.missing) {
        if (userSeq !== mine) return;
        set({ indexingPath: path });
        try {
          await ipc.statsIndex(path);
        } catch {
          continue;
        }
      }
      if (cached.missing.length > 0 && userSeq === mine) {
        const fresh = await ipc.statsUser(paths, emails, query);
        if (userSeq !== mine) return;
        set({ user: fresh });
      }
      set({ indexingPath: null, progress: null });
    } catch (error) {
      if (userSeq !== mine) return;
      set({ error: errorMessage(error), loading: false, indexingPath: null, progress: null });
    }
  },

  loadAgents: async () => {
    const mine = ++agentSeq;
    const { preset } = get();
    set({ loading: true, error: null });
    try {
      const usage = await ipc.agentUsage({ since: rangeSince(preset, Math.floor(Date.now() / 1000)), until: null });
      if (agentSeq !== mine) return;
      set({ agents: usage, loading: false });
    } catch (error) {
      if (agentSeq !== mine) return;
      set({ error: errorMessage(error), loading: false });
    }
  },

  loadGlobal: async (currentRepoPath) => {
    await Promise.all([get().loadUser(currentRepoPath), get().loadAgents()]);
  },

  cancelIndexing: async () => {
    const path = get().indexingPath;
    repoSeq += 1;
    userSeq += 1;
    set({ indexingPath: null, progress: null, loading: false });
    if (path) await ipc.statsCancel(path);
  },
}));
