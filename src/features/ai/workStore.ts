import { create } from 'zustand';

export interface ReviewResult {
  stagedSignature: string;
  patchHash: string;
  text: string;
}

export type AiActivityKind = 'commitMessage' | 'review' | 'atomic';

export interface AiActivity {
  kind: AiActivityKind;
  label: string;
}

const activityControllers = new Map<number, AbortController>();
const reviewControllers = new Map<string, AbortController>();
const explainControllers = new Map<string, AbortController>();

function abortMapEntry<K>(map: Map<K, AbortController>, key: K): void {
  const controller = map.get(key);
  if (controller) {
    map.delete(key);
    controller.abort();
  }
}

interface AiWorkState {
  reviews: Record<string, ReviewResult>;
  reviewRuns: Record<string, number>;
  reviewBusy: Record<string, boolean>;
  explains: Record<string, string>;
  explainRuns: Record<string, number>;
  explainBusy: Record<string, boolean>;
  activity: AiActivity | null;
  activityRun: number;
  startActivity: (kind: AiActivityKind, label: string, controller?: AbortController) => number;
  isActivityRun: (run: number) => boolean;
  endActivity: (run: number) => void;
  stopActivity: () => void;
  startReview: (repoPath: string, controller?: AbortController) => number;
  isReviewRun: (repoPath: string, run: number) => boolean;
  endReview: (repoPath: string, run: number) => void;
  stopReview: (repoPath: string) => void;
  setReview: (repoPath: string, result: ReviewResult | null) => void;
  setExplain: (key: string, text: string | null) => void;
  startExplain: (key: string, controller?: AbortController) => number;
  isExplainRun: (key: string, run: number) => boolean;
  endExplain: (key: string, run: number) => void;
  stopExplain: (key: string) => void;
}

export const explainKeyFor = (repoPath: string, oid: string) => `${repoPath}\n${oid}`;

export const useAiWork = create<AiWorkState>((set, get) => ({
  reviews: {},
  reviewRuns: {},
  reviewBusy: {},
  explains: {},
  explainRuns: {},
  explainBusy: {},
  activity: null,
  activityRun: 0,
  startActivity: (kind, label, controller) => {
    const prev = get().activityRun;
    abortMapEntry(activityControllers, prev);
    const run = prev + 1;
    if (controller) activityControllers.set(run, controller);
    set({ activityRun: run, activity: { kind, label } });
    return run;
  },
  isActivityRun: (run) => get().activityRun === run,
  endActivity: (run) => {
    activityControllers.delete(run);
    if (get().activityRun !== run) return;
    set({ activity: null });
  },
  stopActivity: () => {
    abortMapEntry(activityControllers, get().activityRun);
    set((s) => ({ activityRun: s.activityRun + 1, activity: null }));
  },
  startReview: (repoPath, controller) => {
    abortMapEntry(reviewControllers, repoPath);
    if (controller) reviewControllers.set(repoPath, controller);
    const run = (get().reviewRuns[repoPath] ?? 0) + 1;
    set((s) => ({
      reviewRuns: { ...s.reviewRuns, [repoPath]: run },
      reviewBusy: { ...s.reviewBusy, [repoPath]: true },
    }));
    return run;
  },
  isReviewRun: (repoPath, run) => get().reviewRuns[repoPath] === run,
  endReview: (repoPath, run) => {
    if (get().reviewRuns[repoPath] !== run) return;
    reviewControllers.delete(repoPath);
    set((s) => ({ reviewBusy: { ...s.reviewBusy, [repoPath]: false } }));
  },
  stopReview: (repoPath) => {
    abortMapEntry(reviewControllers, repoPath);
    set((s) => ({
      reviewRuns: { ...s.reviewRuns, [repoPath]: (s.reviewRuns[repoPath] ?? 0) + 1 },
      reviewBusy: { ...s.reviewBusy, [repoPath]: false },
    }));
  },
  setReview: (repoPath, result) =>
    set((s) => {
      const reviews = { ...s.reviews };
      if (result) reviews[repoPath] = result;
      else delete reviews[repoPath];
      return { reviews };
    }),
  setExplain: (key, text) =>
    set((s) => {
      const explains = { ...s.explains };
      if (text !== null) explains[key] = text;
      else delete explains[key];
      return { explains };
    }),
  startExplain: (key, controller) => {
    abortMapEntry(explainControllers, key);
    if (controller) explainControllers.set(key, controller);
    const run = (get().explainRuns[key] ?? 0) + 1;
    set((s) => ({
      explainRuns: { ...s.explainRuns, [key]: run },
      explainBusy: { ...s.explainBusy, [key]: true },
    }));
    return run;
  },
  isExplainRun: (key, run) => get().explainRuns[key] === run,
  endExplain: (key, run) => {
    if (get().explainRuns[key] !== run) return;
    explainControllers.delete(key);
    set((s) => ({ explainBusy: { ...s.explainBusy, [key]: false } }));
  },
  stopExplain: (key) => {
    abortMapEntry(explainControllers, key);
    set((s) => ({
      explainRuns: { ...s.explainRuns, [key]: (s.explainRuns[key] ?? 0) + 1 },
      explainBusy: { ...s.explainBusy, [key]: false },
    }));
  },
}));
