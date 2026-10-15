import { create } from 'zustand';
import {
  createForgeProvider,
  parseForgeRemote,
  parseRemote,
  pickForgeRemote,
  type ForgeProvider,
  type ForgeRemote,
  type IssueInfo,
  type PullRequestInfo,
} from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';

const FRESH_MS = 60_000;

interface ForgeSnapshot {
  remoteName: string;
  remoteUrl: string;
  remote: ForgeRemote | null;
  hasAccount: boolean;
  viewerLogin: string | null;
  prs: PullRequestInfo[];
  issues: IssueInfo[];
  issuesError: string | null;
  error: string | null;
  errorDetail: string | null;
  loadedAt: number | null;
}

interface ForgeState {
  repoPath: string | null;
  remoteName: string | null;
  remoteUrl: string | null;
  remote: ForgeRemote | null;
  hasAccount: boolean;
  viewerLogin: string | null;
  prs: PullRequestInfo[];
  issues: IssueInfo[];
  issuesError: string | null;
  loading: boolean;
  error: string | null;
  errorDetail: string | null;
  loadedAt: number | null;
  detailPr: PullRequestInfo | null;
  detailIssue: IssueInfo | null;

  load: (force?: boolean) => Promise<void>;
  openDetail: (pr: PullRequestInfo) => void;
  closeDetail: () => void;
  openIssue: (issue: IssueInfo) => void;
  closeIssue: () => void;
  reset: () => void;
}

const cache = new Map<string, ForgeSnapshot>();
const inFlight = new Set<string>();
const keySeq = new Map<string, number>();

const emptySnapshot = (remoteName: string, remoteUrl: string, remote: ForgeRemote | null): ForgeSnapshot => ({
  remoteName,
  remoteUrl,
  remote,
  hasAccount: false,
  viewerLogin: null,
  prs: [],
  issues: [],
  issuesError: null,
  error: null,
  errorDetail: null,
  loadedAt: null,
});

function hostMatches(a: string, b: string): boolean {
  const strip = (host: string) => host.toLowerCase().split(':')[0];
  return strip(a) === strip(b);
}

function friendlyForgeError(raw: string, host: string): string {
  if (/error sending request|^request failed:|failed to read response/i.test(raw)) {
    return `Could not reach ${host} — check your network or VPN, then retry.`;
  }
  return raw;
}

export function forgeProviderFor(repoPath: string, remote: ForgeRemote): ForgeProvider | null {
  return createForgeProvider(remote, (request) => ipc.forgeRequest(repoPath, remote.host, request));
}

export const useForge = create<ForgeState>((set, get) => ({
  repoPath: null,
  remoteName: null,
  remoteUrl: null,
  remote: null,
  hasAccount: false,
  viewerLogin: null,
  prs: [],
  issues: [],
  issuesError: null,
  loading: false,
  error: null,
  errorDetail: null,
  loadedAt: null,
  detailPr: null,
  detailIssue: null,

  reset: () =>
    set({
      repoPath: null,
      remoteName: null,
      remoteUrl: null,
      remote: null,
      hasAccount: false,
      viewerLogin: null,
      prs: [],
      issues: [],
      issuesError: null,
      loading: false,
      error: null,
      errorDetail: null,
      loadedAt: null,
      detailPr: null,
      detailIssue: null,
    }),

  openDetail: (pr) => set({ detailPr: pr }),
  closeDetail: () => set({ detailPr: null }),
  openIssue: (issue) => set({ detailIssue: issue }),
  closeIssue: () => set({ detailIssue: null }),

  load: async (force = false) => {
    const { repo, remotes, branches } = useRepo.getState();
    const headUpstream = branches.find((b) => !b.isRemote && b.isHead)?.upstream ?? null;
    const origin = pickForgeRemote(remotes, headUpstream);
    if (!repo || !origin) {
      get().reset();
      return;
    }
    const path = repo.path;
    const key = `${path}|${origin.url}`;
    let remote = parseForgeRemote(origin.url);
    if (!remote) {
      try {
        const accounts = await ipc.accountList();
        const parsed = parseRemote(origin.url);
        const matched = parsed
          ? accounts.find((account) => hostMatches(account.host, parsed.host))
          : undefined;
        remote = parseForgeRemote(origin.url, { accountProvider: matched?.provider ?? null });
      } catch {
        remote = null;
      }
    }
    const provider = remote ? forgeProviderFor(path, remote) : null;

    if (!remote || !provider) {
      const snapshot = emptySnapshot(origin.name, origin.url, null);
      cache.set(key, snapshot);
      set({ repoPath: path, loading: false, ...snapshot });
      return;
    }

    const cached = cache.get(key);
    const pointingElsewhere = get().repoPath !== path || get().remoteUrl !== origin.url;
    if (pointingElsewhere) {
      set({
        repoPath: path,
        loading: inFlight.has(key) && !cached,
        detailPr: null,
        detailIssue: null,
        ...(cached ?? emptySnapshot(origin.name, origin.url, remote)),
      });
    }
    const fresh =
      cached != null &&
      cached.loadedAt !== null &&
      cached.hasAccount &&
      Date.now() - cached.loadedAt < FRESH_MS;
    if (!force && (fresh || inFlight.has(key))) return;

    const token = (keySeq.get(key) ?? 0) + 1;
    keySeq.set(key, token);
    inFlight.add(key);
    set({
      repoPath: path,
      remoteName: origin.name,
      remoteUrl: origin.url,
      remote,
      loading: true,
      ...(cached ? {} : { prs: [], issues: [], issuesError: null, hasAccount: false, error: null, errorDetail: null, loadedAt: null }),
    });

    const stillCurrent = () =>
      keySeq.get(key) === token &&
      useRepo.getState().repo?.path === path &&
      get().repoPath === path &&
      get().remoteUrl === origin.url;
    const base = { remoteName: origin.name, remoteUrl: origin.url, remote };
    try {
      const [accounts, outcome, issueOutcome, viewer] = await Promise.all([
        ipc.accountList(),
        provider.listOpenPullRequests().then(
          (prs) => ({ prs, raw: null as string | null }),
          (error) => ({
            prs: null,
            raw: (error as { message?: string }).message ?? String(error),
          }),
        ),
        provider.supportsIssues
          ? provider.listOpenIssues().then(
              (issues) => ({ issues, error: null as string | null }),
              (error) => ({
                issues: null,
                error: (error as { message?: string }).message ?? String(error),
              }),
            )
          : Promise.resolve({ issues: [] as IssueInfo[], error: null as string | null }),
        provider.currentUser().catch(() => null),
      ]);
      const issueFields = {
        issues: issueOutcome.issues ?? cached?.issues ?? [],
        issuesError: issueOutcome.error ? friendlyForgeError(issueOutcome.error, remote.host) : null,
      };
      const hasAccount = accounts.some((account) => hostMatches(account.host, remote.host));
      const viewerLogin = viewer?.username ?? cached?.viewerLogin ?? null;
      let snapshot: ForgeSnapshot;
      if (!hasAccount) {
        snapshot = { ...base, hasAccount: false, viewerLogin, prs: [], issues: [], issuesError: null, error: null, errorDetail: null, loadedAt: Date.now() };
      } else if (outcome.prs) {
        snapshot = { ...base, hasAccount: true, viewerLogin, prs: outcome.prs, ...issueFields, error: null, errorDetail: null, loadedAt: Date.now() };
      } else {
        const raw = outcome.raw ?? 'request failed';
        snapshot = {
          ...base,
          hasAccount: true,
          viewerLogin,
          prs: cached?.prs ?? [],
          ...issueFields,
          error: friendlyForgeError(raw, remote.host),
          errorDetail: raw,
          loadedAt: Date.now(),
        };
      }
      cache.set(key, snapshot);
      if (stillCurrent()) set({ loading: false, ...snapshot });
    } catch (error) {
      const raw = (error as { message?: string }).message ?? String(error);
      if (stillCurrent()) {
        set({
          loading: false,
          error: friendlyForgeError(raw, remote.host),
          errorDetail: raw,
          loadedAt: Date.now(),
        });
      }
    } finally {
      inFlight.delete(key);
    }
  },
}));
