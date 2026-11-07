import { create } from 'zustand';
import type { OrchestraRoles } from './roles';
import type { AgentRunState, OrchestraMessage, Plan } from './types';

export interface PendingPlan {
  messageId: string;
  run: string;
  from: string;
  plan: Plan;
  repoPath: string;
}

export interface OrchestraRun {
  id: string;
  task: string;
  repoPath: string;
  createdAt: number;
  workers: string[];
  roles: OrchestraRoles;
}

export interface AgentRunStatus {
  run: string;
  callsign: string;
  state: AgentRunState;
  text: string;
  ts: number;
}

interface OrchestraState {
  runs: Record<string, OrchestraRun>;
  statuses: Record<string, AgentRunStatus>;
  pendingPlans: PendingPlan[];
  feed: OrchestraMessage[];
  seen: Record<string, true>;
  addRun: (run: OrchestraRun) => void;
  setWorkers: (run: string, workers: string[]) => void;
  setStatus: (run: string, callsign: string, state: AgentRunState, text?: string) => void;
  addPlan: (plan: PendingPlan) => void;
  resolvePlan: (messageId: string) => void;
  record: (message: OrchestraMessage) => boolean;
}

const FEED_MAX = 200;

export const statusKey = (run: string, callsign: string): string => `${run}:${callsign}`;

export const useOrchestra = create<OrchestraState>()((set, get) => ({
  runs: {},
  statuses: {},
  pendingPlans: [],
  feed: [],
  seen: {},
  addRun: (run) => set((s) => ({ runs: { ...s.runs, [run.id]: run } })),
  setWorkers: (run, workers) =>
    set((s) => {
      const existing = s.runs[run];
      if (!existing) return s;
      return { runs: { ...s.runs, [run]: { ...existing, workers } } };
    }),
  setStatus: (run, callsign, state, text = '') =>
    set((s) => ({
      statuses: {
        ...s.statuses,
        [statusKey(run, callsign)]: { run, callsign, state, text, ts: Date.now() },
      },
    })),
  addPlan: (plan) =>
    set((s) =>
      s.pendingPlans.some((p) => p.messageId === plan.messageId)
        ? s
        : { pendingPlans: [...s.pendingPlans, plan] },
    ),
  resolvePlan: (messageId) =>
    set((s) => ({ pendingPlans: s.pendingPlans.filter((p) => p.messageId !== messageId) })),
  record: (message) => {
    if (get().seen[message.id]) return false;
    set((s) => ({
      seen: { ...s.seen, [message.id]: true },
      feed: [...s.feed, message].slice(-FEED_MAX),
    }));
    return true;
  },
}));
