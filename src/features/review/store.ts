import { create } from 'zustand';
import { toast } from 'sonner';
import {
  CLI_AGENTS,
  PROJECT_REVIEW_FILE,
  buildReviewPrompt,
  parseReviewFindings,
  placeReviewFinding,
  resolveReviewPreset,
  reviewCommentBody,
  reviewSummaryBody,
  reviewSummaryParts,
  type CliAgentId,
  type CliAgentInfo,
  type CliReviewDone,
  type CliReviewLine,
  type ForgeProvider,
  type ReviewFinding,
  type ReviewFindingStatus,
  type ReviewPreset,
  type ReviewTarget,
} from '@darkmagicstudios/core';
import { ipc, isTauri, listen } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { forgeProviderFor, useForge } from '@/features/forge/store';
import { useSettings } from '@/features/settings/store';
import { recordAgentRunEnd, recordAgentRunStart } from '@/features/stats/agentRuns';
import { loadReviewDiff } from './diff';
import { demoReviewFindings } from './demo';
import type {
  ReviewPostOutcome,
  ReviewRun,
  ReviewSession,
  ReviewStartPreset,
} from './types';

const MAX_LINE_LOG = 400;
const MAX_SAVED_SESSIONS = 20;

interface ReviewState {
  workspaceOpen: boolean;
  startOpen: boolean;
  startPreset: ReviewStartPreset | null;
  agents: CliAgentInfo[];
  agentsLoading: boolean;
  agentsError: string | null;
  agentsLoadedAt: number | null;
  session: ReviewSession | null;
  run: ReviewRun | null;
  posting: boolean;
  postError: string | null;
  saved: Record<string, ReviewSession[]>;
  loadedRepos: Record<string, boolean>;

  openStart: (preset: ReviewStartPreset) => void;
  closeStart: () => void;
  loadAgents: (force?: boolean) => Promise<CliAgentInfo[]>;
  loadDrafts: (repoPath: string, force?: boolean) => Promise<void>;
  startReview: (input: {
    target: ReviewTarget;
    agentId: string;
    presetId: string;
  }) => Promise<void>;
  cancelRun: () => void;
  openSavedSession: (session: ReviewSession) => void;
  closeWorkspace: () => void;
  updateFinding: (id: string, patch: Partial<Pick<ReviewFinding, 'body' | 'suggestion'>>) => void;
  setFindingStatus: (id: string, status: ReviewFindingStatus) => void;
  discardAll: () => void;
  checkOutdated: () => Promise<boolean>;
  postReview: (note: string) => Promise<ReviewPostOutcome>;
  clearPostError: () => void;
}

let unlisteners: Array<() => void> = [];
let demoTimers: number[] = [];

function now(): number {
  return Date.now();
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function labelForAgent(agents: CliAgentInfo[], id: string | null): string {
  return agents.find((agent) => agent.id === id)?.label ?? id ?? 'Agent';
}

function readSaved(value: unknown): ReviewSession | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const session = value as Partial<ReviewSession>;
  if (!session.id || !session.repoPath || !session.target || !session.diff) return null;
  if (!Array.isArray(session.findings)) return null;
  return session as ReviewSession;
}

function mergeFindings(existing: ReviewFinding[], incoming: ReviewFinding[]): ReviewFinding[] {
  const kept = existing.filter((finding) => finding.status === 'posted');
  const seen = new Set(kept.map((finding) => `${finding.path}|${finding.startLine}|${finding.endLine}|${finding.body}`));
  return [
    ...kept,
    ...incoming.filter((finding) => {
      const key = `${finding.path}|${finding.startLine}|${finding.endLine}|${finding.body}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }),
  ];
}

function stopListening(): void {
  for (const unlisten of unlisteners) unlisten();
  unlisteners = [];
}

function stopDemoTimers(): void {
  for (const timer of demoTimers) window.clearTimeout(timer);
  demoTimers = [];
}

const presetFor = (id: string): ReviewPreset =>
  resolveReviewPreset(useSettings.getState().reviewPresets, id);

function targetRemote(target: ReviewTarget): ReturnType<typeof useForge.getState>['remote'] {
  if (target.kind !== 'pullRequest') return null;
  return useForge.getState().remote;
}

function providerFor(target: ReviewTarget): ForgeProvider | null {
  const repoPath = useRepo.getState().repo?.path;
  const remote = targetRemote(target);
  if (!repoPath || !remote) return null;
  return forgeProviderFor(repoPath, remote);
}

export const useReview = create<ReviewState>((set, get) => {
  const persist = (repoPath: string, session: ReviewSession): void => {
    const saved = { ...get().saved };
    const list = (saved[repoPath] ?? []).filter((entry) => entry.id !== session.id);
    saved[repoPath] = [session, ...list].slice(0, MAX_SAVED_SESSIONS);
    set({ saved });
    void ipc.reviewDraftsSave(repoPath, saved[repoPath]).catch(() => {
      toast.warning('Could not save review drafts to disk');
    });
  };

  const updateSession = (session: ReviewSession, persistNow = true): void => {
    set({ session });
    if (persistNow) persist(session.repoPath, session);
  };

  const finishRun = (runId: string, outcome: 'finished' | 'failed' | 'cancelled'): void => {
    recordAgentRunEnd(runId, outcome);
  };

  const applyFindings = (
    session: ReviewSession,
    findings: ReviewFinding[],
    detail: { error?: string | null; skippedFiles?: string[] } = {},
  ): void => {
    const next: ReviewSession = {
      ...session,
      findings: mergeFindings(session.findings, findings),
      skippedFiles: detail.skippedFiles ?? session.skippedFiles,
      error: detail.error ?? null,
      headSha: session.diff.headSha || session.headSha,
      outdated: false,
      outdatedSha: null,
      updatedAt: now(),
    };
    updateSession(next);
  };

  const runDemo = (session: ReviewSession, runId: string, agent: CliAgentInfo): void => {
    const lines = [
      `Starting ${agent.label}…`,
      `Reading ${session.diff.files.length} changed file${session.diff.files.length === 1 ? '' : 's'}`,
      'Checking correctness and edge cases…',
      'Preparing findings…',
    ];
    lines.forEach((line, index) => {
      const timer = window.setTimeout(() => {
        set((state) => {
          if (!state.run || state.run.id !== runId) return state;
          return { run: { ...state.run, lines: [...state.run.lines, line].slice(-MAX_LINE_LOG) } };
        });
      }, 220 + index * 380);
      demoTimers.push(timer);
    });
    const done = window.setTimeout(() => {
      const current = get().session;
      if (!current || !get().run || get().run?.id !== runId) return;
      const findings = demoReviewFindings(current.diff);
      set({ run: null });
      applyFindings(current, findings, {
        skippedFiles: [],
      });
      finishRun(runId, 'finished');
      stopDemoTimers();
    }, 1900);
    demoTimers.push(done);
  };

  const runAgent = async (session: ReviewSession, agent: CliAgentInfo, preset: ReviewPreset): Promise<void> => {
    const projectInstructions = await ipc
      .readFile(session.repoPath, PROJECT_REVIEW_FILE)
      .catch(() => '');
    const promptResult = buildReviewPrompt({
      targetLabel: session.target.label,
      preset,
      files: session.diff.files,
      conventions: [
        useSettings.getState().aiStyle.review.instructions,
        projectInstructions,
      ]
        .filter((entry) => entry.trim())
        .join('\n\n'),
    });
    if (promptResult.included.length === 0) {
      throw new Error('No reviewable text diff was found for this target.');
    }
    const runId = uid('review-run');
    const run: ReviewRun = {
      id: runId,
      sessionId: session.id,
      agentId: agent.id,
      agentLabel: agent.label,
      startedAt: now(),
      status: 'running',
      lines: [],
      error: null,
    };
    set({ run, postError: null });
    recordAgentRunStart({
      id: runId,
      agent: agent.id,
      repo: session.repoPath,
      kind: 'review',
    });

    if (!isTauri()) {
      runDemo(session, runId, agent);
      return;
    }

    const spec = CLI_AGENTS[agent.id as CliAgentId];
    if (!spec) throw new Error(`${agent.label} cannot run headless reviews.`);
    const args = spec.args('');
    if (spec.promptVia === 'arg') args.push(promptResult.prompt);

    const stillCurrent = () => get().run?.id === runId;
    stopListening();
    const unlistenLine = await listen('ai-review-line', (payload) => {
      const event = payload as CliReviewLine;
      if (event.runId !== runId || !stillCurrent()) return;
      set((state) => {
        if (!state.run) return state;
        const line =
          event.stream === 'stderr' && event.line.trim() ? `[stderr] ${event.line}` : event.line;
        return { run: { ...state.run, lines: [...state.run.lines, line].slice(-MAX_LINE_LOG) } };
      });
    });
    const unlistenDone = await listen('ai-review-done', (payload) => {
      const event = payload as CliReviewDone;
      if (event.runId !== runId) return;
      void unlistenLine();
      void unlistenDone();
      unlisteners = unlisteners.filter((entry) => entry !== unlistenLine && entry !== unlistenDone);
      const current = get().session;
      if (!current || current.id !== session.id) return;
      if (event.cancelled) {
        set({ run: null });
        finishRun(runId, 'cancelled');
        return;
      }
      if (event.timedOut) {
        set({ run: { ...run, status: 'failed', error: 'The agent timed out.' } });
        finishRun(runId, 'failed');
        return;
      }
      if (event.status !== 0 && !event.output.trim()) {
        const detail = event.stderr.trim().slice(0, 500);
        set({
          run: {
            ...run,
            status: 'failed',
            error: detail
              ? `The agent exited with code ${event.status}: ${detail}`
              : `The agent exited with code ${event.status}.`,
          },
        });
        finishRun(runId, 'failed');
        return;
      }
      const parsed = parseReviewFindings(event.output, current.diff.files);
      if (parsed.error) {
        set({ run: { ...run, status: 'failed', error: parsed.error } });
        finishRun(runId, 'failed');
        return;
      }
      set({ run: null });
      applyFindings(current, parsed.findings, {
        error: parsed.ignored > 0 ? `${parsed.ignored} finding(s) were ignored because they were malformed.` : null,
        skippedFiles: promptResult.skipped,
      });
      finishRun(runId, 'finished');
    });
    unlisteners = [unlistenLine, unlistenDone];
    if (!stillCurrent() || get().session?.id !== session.id) {
      stopListening();
      return;
    }

    try {
      await ipc.aiCliReviewStart({
        program: agent.path,
        args,
        stdin: spec.promptVia === 'stdin' ? promptResult.prompt : '',
        cwd: session.repoPath,
        timeoutSecs: 600,
        runId,
      });
    } catch (error) {
      stopListening();
      const message = (error as { message?: string }).message ?? String(error);
      set({ run: { ...run, status: 'failed', error: message } });
      finishRun(runId, 'failed');
    }
  };

  return {
    workspaceOpen: false,
    startOpen: false,
    startPreset: null,
    agents: [],
    agentsLoading: false,
    agentsError: null,
    agentsLoadedAt: null,
    session: null,
    run: null,
    posting: false,
    postError: null,
    saved: {},
    loadedRepos: {},

    openStart: (preset) => {
      set({ startOpen: true, startPreset: preset, postError: null });
      void get().loadAgents().catch(() => undefined);
    },
    closeStart: () => set({ startOpen: false, startPreset: null }),
    loadAgents: async (force = false) => {
      const state = get();
      const fresh =
        state.agentsLoadedAt !== null && Date.now() - state.agentsLoadedAt < 60_000;
      if (!force && state.agents.length > 0 && fresh) return state.agents;
      set({ agentsLoading: true, agentsError: null });
      try {
        const agents = await ipc.aiCliDetect();
        set({ agents, agentsLoading: false, agentsLoadedAt: Date.now() });
        return agents;
      } catch (error) {
        set({
          agents: [],
          agentsLoading: false,
          agentsError: (error as { message?: string }).message ?? String(error),
        });
        return [];
      }
    },
    loadDrafts: async (repoPath, force = false) => {
      if (!force && get().loadedRepos[repoPath]) return;
      try {
        const raw = await ipc.reviewDraftsLoad(repoPath);
        const sessions = raw.map(readSaved).filter((entry): entry is ReviewSession => entry !== null);
        set((state) => ({
          saved: {
            ...state.saved,
            [repoPath]: sessions.filter((session) => session.repoPath === repoPath),
          },
          loadedRepos: { ...state.loadedRepos, [repoPath]: true },
        }));
      } catch {
        set((state) => ({
          loadedRepos: { ...state.loadedRepos, [repoPath]: true },
        }));
      }
    },
    startReview: async ({ target, agentId, presetId }) => {
      if (get().run) get().cancelRun();
      stopListening();
      const repoPath = useRepo.getState().repo?.path;
      if (!repoPath) throw new Error('Open a repository first.');
      const agent = get().agents.find((entry) => entry.id === agentId);
      if (!agent) throw new Error('Pick an installed agent first.');
      const preset = presetFor(presetId);
      const settings = useSettings.getState();
      settings.setReviewAgent(agentId);
      settings.setReviewPresetId(presetId);

      await get().loadDrafts(repoPath);
      const remote = targetRemote(target);
      const diff = await loadReviewDiff(repoPath, target, remote);
      const reviewable = diff.files.filter((file) => !file.binary && file.patch.trim());
      if (reviewable.length === 0) {
        throw new Error('There is no reviewable text diff for this target.');
      }
      const existing = (get().saved[repoPath] ?? []).find(
        (session) => session.target.key === target.key,
      );
      const currentSha = diff.headSha || target.headSha;
      const reviewedSha = existing?.headSha ?? currentSha;
      const session: ReviewSession = {
        id: existing?.id ?? uid('review'),
        repoPath,
        target: { ...target, headSha: currentSha },
        diff: { ...diff, headSha: currentSha },
        findings: (existing?.findings ?? []).map((finding) => ({
          ...finding,
          placement: placeReviewFinding(finding, diff.files),
        })),
        agentId,
        presetId,
        createdAt: existing?.createdAt ?? now(),
        updatedAt: now(),
        headSha: reviewedSha,
        outdated: existing ? reviewedSha !== currentSha : false,
        outdatedSha: existing && reviewedSha !== currentSha ? currentSha : null,
        postedAt: existing?.postedAt ?? null,
        skippedFiles: existing?.skippedFiles,
        error: null,
      };
      set({ workspaceOpen: true, startOpen: false, startPreset: null, session, postError: null });
      persist(repoPath, session);
      try {
        await runAgent(session, agent, preset);
      } catch (error) {
        const message = (error as { message?: string }).message ?? String(error);
        set({ run: null });
        updateSession({ ...session, error: message });
        toast.error(message);
      }
    },
    cancelRun: () => {
      const run = get().run;
      if (!run) return;
      if (run.status !== 'running') {
        set({ run: null });
        return;
      }
      stopDemoTimers();
      void ipc.aiCliReviewCancel(run.id).catch(() => undefined);
      set({ run: { ...run, status: 'cancelled' } });
      recordAgentRunEnd(run.id, 'cancelled');
      const session = get().session;
      if (session) {
        window.setTimeout(() => {
          const state = get();
          if (state.run?.id === run.id) set({ run: null });
        }, 250);
      }
    },
    openSavedSession: (session) => {
      if (get().run) get().cancelRun();
      stopListening();
      set({
        session,
        workspaceOpen: true,
        startOpen: false,
        startPreset: null,
        run: null,
        postError: null,
      });
      void get().checkOutdated().catch(() => undefined);
    },
    closeWorkspace: () => {
      if (get().run) get().cancelRun();
      stopListening();
      stopDemoTimers();
      set({ workspaceOpen: false, session: null, run: null, postError: null });
    },
    updateFinding: (id, patch) => {
      const session = get().session;
      if (!session) return;
      const findings = session.findings.map((finding) => {
        if (finding.id !== id) return finding;
        const next = { ...finding, ...patch };
        return {
          ...next,
          placement: placeReviewFinding(next, session.diff.files),
        };
      });
      updateSession({ ...session, findings, updatedAt: now() });
    },
    setFindingStatus: (id, status) => {
      const session = get().session;
      if (!session) return;
      const findings = session.findings.map((finding) =>
        finding.id === id ? { ...finding, status } : finding,
      );
      updateSession({ ...session, findings, updatedAt: now() });
    },
    discardAll: () => {
      const session = get().session;
      if (!session) return;
      const findings = session.findings.map((finding) =>
        finding.status === 'draft' ? { ...finding, status: 'discarded' as const } : finding,
      );
      updateSession({ ...session, findings, updatedAt: now() });
    },
    clearPostError: () => set({ postError: null }),
    checkOutdated: async () => {
      const session = get().session;
      if (!session) return false;
      let headSha: string | null = null;
      if (session.target.kind === 'pullRequest' && session.target.pullRequest) {
        const provider = providerFor(session.target);
        if (!provider) return false;
        const detail = await provider.getPullRequest(session.target.pullRequest.number);
        headSha = detail.pullRequest.headSha;
      } else if (session.target.kind === 'branch') {
        const info = await ipc.repoInfo(session.repoPath);
        headSha = info.headOid;
      }
      if (!headSha || headSha === session.headSha) {
        if (session.outdated) updateSession({ ...session, outdated: false, outdatedSha: null });
        return false;
      }
      updateSession({ ...session, outdated: true, outdatedSha: headSha });
      return true;
    },
    postReview: async (note) => {
      const session = get().session;
      if (!session) throw new Error('No review session is open.');
      if (get().run?.status === 'running') {
        throw new Error('Wait for the running review to finish before posting.');
      }
      const target = session.target;
      if (target.kind !== 'pullRequest' || !target.pullRequest) {
        throw new Error('Local-only reviews are not posted. Copy a finding or keep the drafts here.');
      }
      const provider = providerFor(target);
      if (!provider) throw new Error('Connect a hosting account for this remote first.');
      const preset = presetFor(session.presetId);
      const current = await provider.getPullRequest(target.pullRequest.number);
      const currentSha = current.pullRequest.headSha;
      if (currentSha && currentSha !== session.headSha) {
        updateSession({ ...session, outdated: true, outdatedSha: currentSha });
      }
      const active = session.findings.filter((finding) => finding.status !== 'discarded');
      if (active.length === 0) throw new Error('There is nothing to post.');
      const parts = reviewSummaryParts(active);
      const body = reviewSummaryBody(active, preset.label, note);
      const comments = parts.inline.map((finding) => ({
        path: finding.path,
        oldPath:
          session.diff.files.find((file) => file.path === finding.path)?.oldPath ?? null,
        startLine: finding.startLine || null,
        endLine: finding.endLine || finding.startLine,
        side: finding.side,
        body: reviewCommentBody(finding),
      }));
      set({ posting: true, postError: null });
      try {
        const result = await provider.submitReview({
          number: target.pullRequest.number,
          body,
          comments,
          headSha: currentSha || session.headSha,
          diffRefs: session.diff.diffRefs,
        });
        const findings = session.findings.map((finding) =>
          finding.status === 'discarded' ? finding : { ...finding, status: 'posted' as const },
        );
        const next: ReviewSession = {
          ...session,
          findings,
          postedAt: now(),
          outdated: false,
          outdatedSha: null,
          updatedAt: now(),
          headSha: currentSha || session.headSha,
        };
        updateSession(next);
        return {
          posted: result.inline,
          url: result.url,
          failed: result.failed,
          errors: result.errors,
        };
      } catch (error) {
        const message = (error as { message?: string }).message ?? String(error);
        set({ postError: message });
        throw error;
      } finally {
        set({ posting: false });
      }
    },
  };
});

export function sessionPreset(session: ReviewSession | null): ReviewPreset {
  return presetFor(session?.presetId ?? useSettings.getState().reviewPresetId);
}

export function agentLabel(agents: CliAgentInfo[], id: string | null): string {
  return labelForAgent(agents, id);
}

export function openReviewStart(preset: ReviewStartPreset): void {
  useReview.getState().openStart(preset);
}
