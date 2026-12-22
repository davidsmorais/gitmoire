import type {
  BranchDetail,
  BranchInfo,
  BatchCommit,
  BisectMark,
  BisectState,
  CliAgentInfo,
  CliReviewRequest,
  CliRunRequest,
  CliRunResult,
  CliSessionInfo,
  CommitFileInfo,
  CommitInfo,
  CommitSignatureStatus,
  ConflictFile,
  CreatedCommit,
  DiscoveredRepo,
  FileDiff,
  HistoryPage,
  HistoryPosition,
  HistorySearch,
  HistorySearchQuery,
  HistoryQuery,
  HttpRequest,
  HttpResponse,
  HttpStreamHandlers,
  HttpStreamResult,
  ProjectsState,
  InteractiveRebaseState,
  RebaseTodoEntry,
  ReflogEntry,
  ReflogRestoreMode,
  ReflogRestoreResult,
  RecentRepository,
  RemoteInfo,
  RepoLogoSource,
  RepositoryInfo,
  HookInfo,
  StashInfo,
  StatusSummary,
  SubmoduleInfo,
  TagInfo,
  WorkUnitFile,
  WorkingStat,
  WorktreeAddRequest,
  WorktreeInfo,
} from '@darkmagicstudios/core';
import { AiAbortError } from '@darkmagicstudios/core';
import type { CompareResult, DirListing, FileBlame, LfsSnapshot, PatchSummary } from '@darkmagicstudios/core';
import type {
  AgentRun,
  AgentRunOutcome,
  AgentRunQuery,
  AgentUsage,
  IndexOutcome,
  Milestone,
  RepoCommitTotal,
  RepoStats,
  ReplayCommit,
  ReplayQuery,
  RepoRecords,
  StatsQuery,
  UserStats,
} from '@darkmagicstudios/core';
import type {
  OpenCodePluginStatus,
  OrchestraMessage,
  OrchestraSend,
  OrchestraSkillStatus,
} from '@/features/orchestra/types';
let demo = null as unknown as typeof import('./demo');

export interface OpOutcome {
  status: 'ok' | 'conflicts' | 'up_to_date' | 'fast_forward' | 'squash' | 'paused';
  message: string;
  undoToken?: string | null;
}

export interface PullPreview {
  branch: string;
  upstream: string;
  ahead: number;
  behind: number;
  mode: 'up_to_date' | 'fast_forward' | 'merge' | 'rebase';
  conflictFiles: string[];
  dirtyFiles: string[];
}

export interface IpcError {
  code: string;
  message: string;
}

export interface GeneratedKey {
  path: string;
  publicKey: string;
}

export type MergedState = 'Merged' | 'Unmerged' | 'Unknown';

export interface CleanupBranch {
  name: string;
  isRemote: boolean;
  ahead: number;
  behind: number;
  upstream: string | null;
  merged: MergedState;
  targetOid8: string;
  protection: string | null;
  lastCommitTime: number;
}

export interface HostingAccount {
  host: string;
  username: string;
  provider: string;
  verified: boolean;
  email?: string | null;
  verifiedAt?: number | null;
  expiresAt?: string | null;
  isDefault?: boolean;
}

export interface CliToolStatus {
  path: string;
  aliasPath?: string;
  outdated?: boolean;
}

export interface OrchestraCliEnv {
  dir: string;
  exe: string;
}

export interface EditorInfo {
  id: string;
  label: string;
  path: string;
  launch: 'binary' | 'app';
}

export type CliRequest =
  | { kind: 'open'; path: string }
  | { kind: 'clone'; url: string; into: string; branch?: string };

export type AccountCheckStatus = 'ok' | 'unauthorized' | 'unreachable' | 'unsupported' | 'no_token';

export interface AccountCheckResult {
  status: AccountCheckStatus;
  expiresAt: string | null;
  accounts: HostingAccount[];
}

export const isTauri = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export interface DiscardSnapshot {
  id: string;
  time: number;
  files: string[];
  isRestore: boolean;
}

export interface ReflogPreview {
  commits: CommitInfo[];
  diffs: FileDiff[];
  gained: number | null;
  lost: number | null;
}

if (!isTauri()) {
  demo = await import('./demo');
}

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    if (command.startsWith('remote_') && (error as IpcError | null)?.code === 'hook_failed') {
      window.dispatchEvent(new CustomEvent('git-pre-push-failed', { detail: (error as IpcError).message }));
    }
    throw error;
  }
}

export async function listen(event: string, handler: (payload: unknown) => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen(event, (e) => handler(e.payload));
  return unlisten;
}

const delay = (ms = 120) => new Promise((r) => setTimeout(r, ms));

const demoLfsUnconfirmed = (): string[] =>
  typeof location !== 'undefined' && new URLSearchParams(location.search).has('lfs')
    ? demo.demoLfs.paths
    : [];

const DEMO_AI_KEYS = 'gitmoire-demo-ai-keys';
let demoCli: CliToolStatus | null = null;

function demoAiKeys(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(DEMO_AI_KEYS) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
}

function demoAiKeysSave(keys: Record<string, string>): void {
  localStorage.setItem(DEMO_AI_KEYS, JSON.stringify(keys));
}

export const ipc = {
  async diagnosticsExport(): Promise<string> {
    if (!isTauri()) return 'gitmoire (browser demo)\nOS and Git engine versions are available in the desktop app.\n\nNo recent errors.';
    return invoke('diagnostics_export');
  },
  async openRepository(path: string): Promise<RepositoryInfo> {
    if (!isTauri()) {
      await delay();
      return demo.demoRepoAt(path);
    }
    return invoke('repo_open', { path });
  },
  async repoInfo(path: string): Promise<RepositoryInfo> {
    if (!isTauri()) return demo.demoRepoAt(path);
    return invoke('repo_info', { path });
  },
  async refFingerprint(path: string): Promise<string> {
    if (!isTauri()) return 'demo';
    return invoke('repo_ref_fingerprint', { path });
  },
  async initRepository(path: string): Promise<RepositoryInfo> {
    if (!isTauri()) return demo.demoRepo;
    return invoke('repo_init', { path });
  },
  async cloneRepository(
    url: string,
    into: string,
    branch?: string | null,
    depth?: number | null,
    initSubmodules?: boolean,
  ): Promise<string> {
    if (!isTauri()) {
      await delay(600);
      return demo.demoRepo.path;
    }
    return invoke('repo_clone', {
      url,
      into,
      branch: branch ?? null,
      depth: depth ?? null,
      initSubmodules: initSubmodules === true,
    });
  },
  async status(path: string): Promise<StatusSummary> {
    if (!isTauri()) return demo.demoStatus;
    return invoke('repo_status', { path });
  },
  async workingStatus(path: string): Promise<{ status: StatusSummary; lfs: LfsSnapshot | null }> {
    if (!isTauri()) return { status: demo.demoStatus, lfs: demo.demoLfs };
    return invoke('repo_working_status', { path });
  },
  async workingStat(path: string): Promise<WorkingStat> {
    if (!isTauri()) return demo.demoWorkingStat(path);
    return invoke('repo_working_stat', { path });
  },
  async stateCleanup(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('state_cleanup', { path });
  },
  async recentRepositories(): Promise<RecentRepository[]> {
    if (!isTauri()) return demo.demoRecents;
    return invoke('recent_repositories');
  },
  async removeRecent(path: string): Promise<RecentRepository[]> {
    if (!isTauri()) return demo.demoRecents.filter((r) => r.path !== path);
    return invoke('recent_remove', { path });
  },

  async configGet(path: string | null, key: string): Promise<string | null> {
    if (!isTauri()) return key === 'user.name' ? 'Demo User' : key === 'user.email' ? 'demo@gitmoire.dev' : null;
    return invoke('config_get', { path, key });
  },
  async configSet(path: string | null, key: string, value: string, global: boolean): Promise<void> {
    if (!isTauri()) return;
    return invoke('config_set', { path, key, value, global });
  },

  async stageFile(path: string, file: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('stage_file', { path, file });
  },
  async unstageFile(path: string, file: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('unstage_file', { path, file });
  },
  async stageFiles(path: string, files: string[]): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('stage_files', { path, files });
  },
  async unstageFiles(path: string, files: string[]): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('unstage_files', { path, files });
  },
  async stageAll(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('stage_all', { path });
  },
  async unstageAll(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('unstage_all', { path });
  },
  async discardFile(path: string, file: string): Promise<boolean> {
    if (!isTauri()) return true;
    return invoke('discard_file', { path, file });
  },
  async discardAll(path: string): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('discard_all', { path });
  },
  async discardStagedFile(path: string, file: string): Promise<boolean> {
    if (!isTauri()) return true;
    return invoke('discard_staged_file', { path, file });
  },
  async discardFiles(path: string, files: string[]): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('discard_files', { path, files });
  },
  async discardStagedFiles(path: string, files: string[]): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('discard_staged_files', { path, files });
  },
  async discardStagedAll(path: string): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('discard_staged_all', { path });
  },
  async stageHunk(path: string, file: string, hunkIndex: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('stage_hunk', { path, file, hunkIndex });
  },
  async unstageHunk(path: string, file: string, hunkIndex: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('unstage_hunk', { path, file, hunkIndex });
  },
  async stageLine(path: string, file: string, kind: string, lineNo: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('stage_line', { path, file, kind, lineNo });
  },
  async unstageLine(path: string, file: string, kind: string, lineNo: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('unstage_line', { path, file, kind, lineNo });
  },
  async discardLine(path: string, file: string, kind: string, lineNo: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('discard_line', { path, file, kind, lineNo });
  },
  async discardHunk(path: string, file: string, hunkIndex: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('discard_hunk', { path, file, hunkIndex });
  },
  async discardHunks(path: string, file: string, hunkIndices: number[]): Promise<void> {
    if (!isTauri()) return;
    return invoke('discard_hunks', { path, file, hunkIndices });
  },
  async checkoutFile(path: string, file: string, rev: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('checkout_file', { path, file, rev });
  },
  async readFile(path: string, file: string): Promise<string> {
    if (!isTauri()) return demo.demoTextFile(file) ?? '// demo mode — editing is available in the desktop app\n';
    return invoke('read_file', { path, file });
  },
  async writeFile(path: string, file: string, content: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('write_file', { path, file, content });
  },
  async writeFileBytes(path: string, bytesBase64: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('write_file_bytes', { path, bytesBase64 });
  },
  async openPath(target: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('open_path', { path: target });
  },
  async pathsExist(paths: string[]): Promise<boolean[]> {
    if (!isTauri()) return paths.map((p) => !p.includes('api-gateway'));
    return invoke('paths_exist', { paths });
  },
  async revealPath(target: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('reveal_path', { path: target });
  },
  async compareRefs(path: string, base: string, head: string): Promise<CompareResult> {
    if (!isTauri()) {
      return {
        baseOid: 'demo-base',
        headOid: 'demo-head',
        mergeBase: 'demo-merge-base',
        ahead: [],
        behind: [],
        aheadCount: 0,
        behindCount: 0,
        files: await demo.demoCommitFiles(),
      };
    }
    return invoke('compare_refs', { path, base, head });
  },
  async compareFileDiff(
    path: string,
    baseOid: string,
    headOid: string,
    file: string,
    oldPath?: string | null,
    contextLines = 3,
  ): Promise<FileDiff> {
    if (!isTauri()) return demo.demoFileDiffFor(file);
    return invoke('compare_file_diff', { path, baseOid, headOid, file, oldPath: oldPath ?? null, contextLines });
  },
  async patchFormat(path: string, oids: string[]): Promise<string> {
    if (!isTauri()) {
      return `From ${oids[0] ?? 'demo'} Mon Sep 17 00:00:00 2001
Subject: [PATCH] demo

---
`;
    }
    return invoke('patch_format', { path, oids });
  },
  async patchInspect(path: string, patch: string): Promise<PatchSummary> {
    if (!isTauri()) {
      if (!patch.includes('diff --git')) throw { message: 'no file changes found in the patch' };
      return { files: [{ path: 'demo.txt', additions: 1, deletions: 0 }], additions: 1, deletions: 0 };
    }
    return invoke('patch_inspect', { path, patch });
  },
  async patchApply(path: string, patch: string): Promise<PatchSummary> {
    if (!isTauri()) {
      await delay(200);
      return { files: [{ path: 'demo.txt', additions: 1, deletions: 0 }], additions: 1, deletions: 0 };
    }
    return invoke('patch_apply', { path, patch });
  },
  async ignoreAppend(path: string, pattern: string): Promise<boolean> {
    if (!isTauri()) return true;
    return invoke('ignore_append', { path, pattern });
  },
  async ignoreTracked(path: string, files: string[]): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('ignore_tracked', { path, files });
  },
  async ignoreUntrack(path: string, files: string[]): Promise<number> {
    if (!isTauri()) return 0;
    return invoke('ignore_untrack', { path, files });
  },
  async deleteFile(path: string, file: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('delete_file', { path, file });
  },
  async lfsStatus(path: string): Promise<LfsSnapshot> {
    if (!isTauri()) return demo.demoLfs;
    return invoke('lfs_status', { path });
  },
  async lfsUnconfirmed(path: string): Promise<string[]> {
    if (!isTauri()) return demoLfsUnconfirmed().slice(0, 1);
    return invoke('lfs_unconfirmed', { path });
  },
  async commit(path: string, message: string, runHooks = false, confirmLfs = false): Promise<string> {
    if (!isTauri()) {
      await delay(200);
      if (!confirmLfs && demoLfsUnconfirmed().length > 0) {
        throw { code: 'lfs_unconfirmed', message: 'LFS files need confirmation (demo)' };
      }
      return 'demo-commit-oid';
    }
    return invoke('commit_create', { path, message, runHooks, confirmLfs });
  },
  async amend(
    path: string,
    message: string | null,
    noVerify: boolean,
    runHooks = false,
    confirmLfs = false,
    retag = false,
  ): Promise<string> {
    if (!isTauri()) {
      if (!confirmLfs && demoLfsUnconfirmed().length > 0) {
        throw { code: 'lfs_unconfirmed', message: 'LFS files need confirmation (demo)' };
      }
      return 'demo-amend-oid';
    }
    return invoke('commit_amend', { path, message, noVerify, runHooks, confirmLfs, retag });
  },
  async amendMessage(path: string, message: string, retag = false): Promise<string> {
    if (!isTauri()) {
      await delay(200);
      demo.demoAmendHeadMessage(message);
      return 'demo-amend-message-oid';
    }
    return invoke('commit_amend_message', { path, message, retag });
  },
  async headTags(path: string): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('commit_head_tags', { path });
  },
  async revert(path: string, oid: string): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: 'Reverted (demo)' };
    return invoke('commit_revert', { path, oid });
  },

  async historySetHidden(path: string, refs: string[]): Promise<void> {
    if (!isTauri()) return;
    return invoke('history_set_hidden', { path, refs });
  },
  async historyReplay(path: string, query: ReplayQuery): Promise<ReplayCommit[]> {
    if (!isTauri()) {
      await delay(60);
      return demo.demoReplay(query);
    }
    return invoke('history_replay', { path, query });
  },
  async history(path: string, query: HistoryQuery): Promise<HistoryPage> {
    if (!isTauri()) {
      await delay(60);
      return demo.demoHistory(query);
    }
    return invoke('history_list', { path, query });
  },
  async historyPosition(path: string, rev: string): Promise<HistoryPosition | null> {
    if (!isTauri()) return demo.demoHistoryPosition(rev);
    return invoke('history_position', { path, rev });
  },
  async historySearch(path: string, query: HistorySearchQuery): Promise<HistorySearch> {
    if (!isTauri()) {
      await delay(40);
      return demo.demoHistorySearch(query);
    }
    return invoke('history_search', { path, query });
  },
  async commitVerifySignature(path: string, oid: string): Promise<CommitSignatureStatus> {
    if (!isTauri()) return demo.demoCommitVerifySignature(oid);
    return invoke('commit_verify_signature', { path, oid });
  },
  async commitInfo(path: string, oid: string): Promise<CommitInfo> {
    if (!isTauri()) return demo.demoCommitInfo(oid);
    return invoke('history_commit', { path, oid });
  },
  async fileHistory(
    path: string,
    file: string,
    limit?: number,
    skip?: number,
  ): Promise<HistoryPage> {
    if (!isTauri()) {
      await delay(60);
      return demo.demoHistory({ skip: skip ?? 0, limit: limit ?? 25 });
    }
    return invoke('history_file', { path, file, limit, skip });
  },
  async fileBlame(path: string, file: string, rev?: string | null): Promise<FileBlame> {
    if (!isTauri()) {
      await delay(150);
      return demo.demoBlame(file, rev ?? null);
    }
    return invoke('file_blame', { path, file, rev: rev ?? null });
  },
  async repoFiles(path: string): Promise<string[]> {
    if (!isTauri()) {
      return ['src/main.ts', 'src/app/App.tsx', 'src/graph/layout.ts', 'README.md', 'package.json'];
    }
    return invoke('repo_files', { path });
  },
  async repoIgnoredDirs(path: string): Promise<string[]> {
    if (!isTauri()) return demo.demoIgnoredDirs;
    return invoke('repo_ignored_dirs', { path });
  },
  async repoDirEntries(path: string, dir: string): Promise<DirListing> {
    if (!isTauri()) return demo.demoDirListing(dir);
    return invoke('repo_dir_entries', { path, dir });
  },
  async repoWorktreeFiles(path: string, includeIgnored = false): Promise<string[]> {
    if (!isTauri()) {
      if (!includeIgnored) return demo.demoWorktreeFiles;
      return [...demo.demoWorktreeFiles, ...demo.demoWorktreeIgnoredFiles].sort();
    }
    return invoke('repo_worktree_files', { path, includeIgnored });
  },

  async branches(path: string): Promise<BranchInfo[]> {
    if (!isTauri()) return [...demo.demoBranches];
    return invoke('branch_list', { path });
  },
  async branchDetails(path: string): Promise<BranchDetail[]> {
    if (!isTauri()) {
      return demo.demoBranches
        .filter((branch) => !branch.isRemote)
        .map((branch) => ({
          name: branch.name,
          ahead: branch.ahead,
          behind: branch.behind,
          lastCommitTime: branch.lastCommitTime,
        }));
    }
    return invoke('branch_details', { path });
  },
  async createBranch(path: string, name: string, fromOid: string | null, checkout: boolean): Promise<void> {
    if (!isTauri()) return;
    return invoke('branch_create', { path, name, fromOid, checkout });
  },
  async deleteBranch(path: string, name: string, remote: boolean): Promise<void> {
    if (!isTauri()) {
      const index = demo.demoBranches.findIndex(
        (b) => b.name === name && b.isRemote === remote,
      );
      if (index !== -1) demo.demoBranches.splice(index, 1);
      return;
    }
    return invoke('branch_delete', { path, name, remote });
  },
  async deleteRemoteBranch(path: string, remote: string, branch: string): Promise<OpOutcome> {
    if (!isTauri()) {
      const full = `${remote}/${branch}`;
      const index = demo.demoBranches.findIndex((b) => b.name === full && b.isRemote);
      if (index !== -1) demo.demoBranches.splice(index, 1);
      return { status: 'ok', message: `Deleted ${branch} from ${remote} (demo)` };
    }
    return invoke('branch_delete_remote', { path, remote, branch });
  },
  async cleanupBranches(path: string): Promise<CleanupBranch[]> {
    if (!isTauri()) {
      await delay(80);
      return demo.demoBranches.map((b) => ({
        name: b.name,
        isRemote: b.isRemote,
        ahead: b.ahead,
        behind: b.behind,
        upstream: b.upstream,
        merged: b.name === 'main' || b.name === 'origin/main' ? 'Merged' : 'Unknown',
        targetOid8: b.targetOid.slice(0, 8),
        protection: b.isHead ? 'current branch' : null,
        lastCommitTime: b.lastCommitTime,
      }));
    }
    return invoke('cleanup_branches', { path });
  },
  async renameBranch(path: string, oldName: string, newName: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('branch_rename', { path, oldName, newName });
  },
  async checkout(path: string, name: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('branch_checkout', { path, name });
  },
  async checkoutDetached(path: string, rev: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('checkout_detached', { path, rev });
  },
  async merge(path: string, name: string, noFf = false, squash = false): Promise<OpOutcome> {
    if (!isTauri()) return { status: squash ? 'squash' : 'ok', message: `Merged ${name} (demo)` };
    return invoke('branch_merge', { path, name, noFf, squash });
  },
  async mergeSquashUndo(path: string, undoToken: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('merge_squash_undo', { path, undoToken });
  },
  async mergeAbort(path: string): Promise<void> {
    if (!isTauri()) { demo.demoCherryPickAbort(); return; }
    return invoke('merge_abort', { path });
  },
  async mergeContinue(path: string): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: 'Merge complete (demo)' };
    return invoke('merge_continue', { path });
  },
  async mergeMessage(path: string): Promise<string | null> {
    if (!isTauri()) return null;
    return invoke('merge_message', { path });
  },
  async mergeCanFastForward(path: string, target: string, source: string): Promise<boolean> {
    if (!isTauri()) return demo.demoCanFastForward(target, source);
    return invoke('merge_can_ff', { path, target, source });
  },
  async rebase(path: string, upstream: string): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: `Rebased onto ${upstream} (demo)` };
    return invoke('branch_rebase', { path, upstream });
  },
  async rebaseContinue(path: string): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: 'Rebase complete (demo)' };
    return invoke('rebase_continue', { path });
  },
  async interactiveRebasePausedState(path: string): Promise<InteractiveRebaseState | null> {
    if (!isTauri()) return null;
    return invoke('interactive_rebase_paused_state', { path });
  },
  async rebaseAbort(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('rebase_abort', { path });
  },
  async rebaseCommits(path: string, baseOid: string): Promise<CommitInfo[]> {
    if (!isTauri()) {
      await delay(60);
      const all = demo.demoHistory({ skip: 0, limit: 200 }).commits;
      const end = all.findIndex((c) => c.oid === baseOid);
      return all.slice(0, end === -1 ? 5 : end).filter((c) => c.parents.length <= 1);
    }
    return invoke('rebase_commits', { path, baseOid });
  },
  async rebaseInteractive(
    path: string,
    baseOid: string,
    todo: RebaseTodoEntry[],
  ): Promise<OpOutcome> {
    if (!isTauri()) {
      await delay(200);
      demo.demoApplyRewords(todo);
      return { status: 'ok', message: baseOid };
    }
    return invoke('rebase_interactive', { path, baseOid, todo });
  },
  async cherryPick(path: string, oid: string, recordOrigin: boolean): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: 'Cherry-picked (demo)' };
    return invoke('cherry_pick', { path, oid, recordOrigin });
  },
  async cherryPickContinue(path: string): Promise<OpOutcome> {
    if (!isTauri()) return demo.demoCherryPickContinue();
    return invoke('cherry_pick_continue', { path });
  },
  async cherryPickMany(path: string, oids: string[], recordOrigin: boolean): Promise<OpOutcome> {
    if (!isTauri()) return demo.demoCherryPickMany(oids);
    return invoke('cherry_pick_many', { path, oids, recordOrigin });
  },
  async reset(path: string, oid: string, mode: 'soft' | 'mixed' | 'hard'): Promise<void> {
    if (!isTauri()) return;
    return invoke('reset_to', { path, oid, mode });
  },
  async reflogList(path: string, refname?: string | null, limit?: number, skip?: number): Promise<ReflogEntry[]> {
    if (!isTauri()) {
      await delay(60);
      return demo.demoReflogList(refname ?? null, limit ?? 100, skip ?? 0);
    }
    return invoke('reflog_list', { path, refname: refname ?? null, limit: limit ?? 100, skip: skip ?? 0 });
  },
  async reflogRestore(
    path: string,
    oid: string,
    mode: ReflogRestoreMode,
    branchName?: string | null,
  ): Promise<ReflogRestoreResult> {
    if (!isTauri()) {
      await delay(200);
      return demo.demoReflogRestore(oid, mode, branchName ?? null);
    }
    return invoke('reflog_restore', { path, oid, mode, branchName: branchName ?? null });
  },
  async reflogPreview(path: string, oldOid: string, newOid: string): Promise<ReflogPreview> {
    if (!isTauri()) return demo.demoReflogPreview(oldOid, newOid);
    return invoke('reflog_preview', { path, oldOid, newOid });
  },
  async discardSnapshots(path: string): Promise<DiscardSnapshot[]> {
    if (!isTauri()) return demo.demoDiscardSnapshots();
    return invoke('discard_snapshots', { path });
  },
  async discardSnapshotPreview(path: string, id: string): Promise<FileDiff[]> {
    if (!isTauri()) return demo.demoDiscardSnapshotPreview(id);
    return invoke('discard_snapshot_preview', { path, id });
  },
  async discardSnapshotRestore(path: string, id: string): Promise<void> {
    if (!isTauri()) return demo.demoDiscardSnapshotRestore(id);
    return invoke('discard_snapshot_restore', { path, id });
  },

  async remotes(path: string): Promise<RemoteInfo[]> {
    if (!isTauri()) return demo.demoRemotes();
    return invoke('remote_list', { path });
  },
  async remoteAdd(path: string, name: string, url: string): Promise<void> {
    if (!isTauri()) {
      demo.demoAddRemote(name, url);
      return;
    }
    return invoke('remote_add', { path, name, url });
  },
  async remoteEdit(path: string, name: string, newName: string, url: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('remote_edit', { path, name, newName, url });
  },
  async remoteRemove(path: string, name: string): Promise<void> {
    if (!isTauri()) {
      demo.demoRemoveRemote(name);
      return;
    }
    return invoke('remote_remove', { path, name });
  },
  async fetch(path: string, remote: string, tags: boolean, prune: boolean): Promise<OpOutcome> {
    if (!isTauri()) {
      await delay(400);
      return { status: 'ok', message: `Fetched ${remote} (demo)` };
    }
    return invoke('remote_fetch', { path, remote, tags, prune });
  },
  async pullPreview(path: string, remote: string, mode?: 'merge' | 'rebase'): Promise<PullPreview> {
    if (!isTauri()) {
      await delay(300);
      return {
        branch: 'main',
        upstream: `${remote}/main`,
        ahead: 0,
        behind: 0,
        mode: 'up_to_date',
        conflictFiles: [],
        dirtyFiles: [],
      };
    }
    return invoke('remote_pull_preview', { path, remote, mode: mode ?? null });
  },
  async pull(
    path: string,
    remote: string,
    mode?: 'merge' | 'rebase',
    skipFetch?: boolean,
  ): Promise<OpOutcome> {
    if (!isTauri()) {
      await delay(400);
      return { status: 'ok', message: 'Already up to date (demo)' };
    }
    return invoke('remote_pull', { path, remote, mode: mode ?? null, skipFetch: skipFetch ?? false });
  },
  async push(
    path: string,
    remote: string,
    force: boolean,
    withTags: boolean,
    setUpstream: boolean,
    branch?: string,
    forceAnyway = false,
  ): Promise<OpOutcome> {
    if (!isTauri()) {
      await delay(400);
      return { status: 'ok', message: `Pushed to ${remote} (demo)` };
    }
    return invoke('remote_push', {
      path,
      remote,
      branch: branch ?? null,
      force,
      withTags,
      setUpstream,
      forceAnyway,
    });
  },
  async pullBranch(path: string, branch: string): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: `Pulled ${branch} (demo)` };
    return invoke('remote_pull_branch', { path, branch });
  },
  async pushTag(path: string, remote: string, tag: string, force = false): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: `Pushed tag ${tag} (demo)` };
    return invoke('remote_push_tag', { path, remote, tag, force });
  },
  async deleteTagRemote(path: string, remote: string, tag: string): Promise<OpOutcome> {
    if (!isTauri()) return { status: 'ok', message: `Deleted tag ${tag} from ${remote} (demo)` };
    return invoke('remote_delete_tag', { path, remote, tag });
  },

  async stashes(path: string): Promise<StashInfo[]> {
    if (!isTauri()) return demo.demoStashes;
    return invoke('stash_list', { path });
  },
  async stashCreate(
    path: string,
    message: string | null,
    includeUntracked: boolean,
    paths: string[] = [],
    keepIndex = false,
  ): Promise<void> {
    if (!isTauri()) return;
    return invoke('stash_create', { path, message, includeUntracked, paths, keepIndex });
  },
  async stashRename(path: string, index: number, message: string): Promise<void> {
    if (!isTauri()) {
      const stash = demo.demoStashes[index];
      if (stash) stash.message = message;
      return;
    }
    return invoke('stash_rename', { path, index, message });
  },
  async stashApply(path: string, index: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('stash_apply', { path, index });
  },
  async stashPop(path: string, index: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('stash_pop', { path, index });
  },
  async stashDrop(path: string, index: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('stash_drop', { path, index });
  },
  async stashFiles(path: string, index: number): Promise<CommitFileInfo[]> {
    if (!isTauri()) return demo.demoCommitFiles();
    return invoke('stash_files', { path, index });
  },
  async stashRestoreFiles(path: string, index: number, paths: string[]): Promise<string[]> {
    if (!isTauri()) return paths;
    return invoke('stash_restore_files', { path, index, paths });
  },

  async hooksList(path: string): Promise<HookInfo[]> {
    if (!isTauri()) return demo.demoHooks;
    return invoke('hooks_list', { path });
  },
  async hookRead(path: string, name: string): Promise<string> {
    if (!isTauri()) return demo.demoHookSource(name);
    return invoke('hook_read', { path, name });
  },
  async hookSetEnabled(path: string, name: string, enabled: boolean): Promise<void> {
    if (!isTauri()) return;
    return invoke('hook_set_enabled', { path, name, enabled });
  },

  async tags(path: string): Promise<TagInfo[]> {
    if (!isTauri()) return demo.demoTags;
    return invoke('tag_list', { path });
  },
  async tagCreate(path: string, name: string, target: string | null, message: string | null): Promise<void> {
    if (!isTauri()) return;
    return invoke('tag_create', { path, name, target, message });
  },
  async tagDelete(path: string, name: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('tag_delete', { path, name });
  },

  async submodules(path: string): Promise<SubmoduleInfo[]> {
    if (!isTauri()) return [{ name: 'vendor/libfoo', path: 'vendor/libfoo', url: 'https://github.com/demo/libfoo', headOid: 'abc123' }];
    return invoke('submodule_list', { path });
  },
  async submoduleUpdate(path: string, name: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('submodule_update', { path, name });
  },
  async submoduleInit(path: string, name: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('submodule_init', { path, name });
  },
  async submoduleAdd(path: string, url: string, relPath: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('submodule_add', { path, url, relPath });
  },
  async submoduleRemove(path: string, name: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('submodule_remove', { path, name });
  },

  async worktrees(path: string, includeDirty = true): Promise<WorktreeInfo[]> {
    if (!isTauri()) {
      if (path === demo.demoRepo.path) return demo.demoWorktrees;
      const name = path.split(/[\\/]/).filter(Boolean).pop() ?? 'repo';
      return [
        {
          name,
          displayName: name,
          path,
          branch: 'main',
          headOid: demo.demoWorktrees[0]?.headOid ?? null,
          isMain: true,
          isCurrent: true,
          isLocked: false,
          isDetached: false,
          isMissing: false,
          isDirty: null,
          changedFileCount: null,
          isMerged: false,
        },
      ];
    }
    return invoke('worktree_list', { path, includeDirty });
  },
  async worktreeAdd(path: string, request: WorktreeAddRequest): Promise<string> {
    if (!isTauri()) {
      await delay(300);
      return request.directory;
    }
    return invoke('worktree_add', { path, request });
  },
  async worktreeRemove(path: string, name: string, force: boolean): Promise<void> {
    if (!isTauri()) return;
    return invoke('worktree_remove', { path, name, force });
  },
  async worktreeRename(path: string, name: string, newName: string): Promise<string> {
    if (!isTauri()) return newName;
    return invoke('worktree_rename', { path, name, newName });
  },
  async worktreePrune(path: string): Promise<string[]> {
    if (!isTauri()) return demo.demoWorktrees.filter((w) => w.isMissing).map((w) => w.name);
    return invoke('worktree_prune', { path });
  },
  async worktreeRunSetup(path: string, script: string): Promise<string> {
    if (!isTauri()) {
      await delay(300);
      return `demo: ran setup in ${path}`;
    }
    return invoke('worktree_run_setup', { path, script });
  },
  async worktreeEnvFiles(path: string): Promise<string[]> {
    if (!isTauri()) {
      await delay(120);
      return demo.demoWorktreeEnvFiles;
    }
    return invoke('worktree_env_files', { path });
  },
  async worktreeCopyEnv(path: string, worktreePath: string): Promise<string[]> {
    if (!isTauri()) {
      await delay(200);
      return demo.demoWorktreeEnvFiles;
    }
    return invoke('worktree_copy_env', { path, worktreePath });
  },

  async diffFile(
    path: string,
    file: string,
    staged: boolean,
    contextLines?: number,
    uncapped?: boolean,
    ignoreWhitespace?: boolean,
  ): Promise<FileDiff> {
    if (!isTauri()) return demo.demoFileDiffFor(file);
    return invoke('diff_file', {
      path,
      file,
      staged,
      contextLines: contextLines ?? null,
      uncapped: uncapped ?? false,
      ignoreWhitespace: ignoreWhitespace ?? false,
    });
  },
  async diffCommit(path: string, oid: string, contextLines?: number): Promise<FileDiff[]> {
    if (!isTauri()) return demo.demoCommitDiff();
    return invoke('diff_commit', { path, oid, contextLines: contextLines ?? null });
  },
  async commitFiles(path: string, oid: string): Promise<CommitFileInfo[]> {
    if (!isTauri()) return demo.demoCommitFiles();
    return invoke('diff_commit_files', { path, oid });
  },
  async commitFileDiff(
    path: string,
    oid: string,
    file: string,
    oldPath?: string | null,
    contextLines?: number,
    uncapped?: boolean,
    ignoreWhitespace?: boolean,
  ): Promise<FileDiff> {
    if (!isTauri()) return demo.demoFileDiffFor(file);
    return invoke('diff_commit_file', {
      path,
      oid,
      file,
      oldPath: oldPath ?? null,
      contextLines: contextLines ?? null,
      uncapped: uncapped ?? false,
      ignoreWhitespace: ignoreWhitespace ?? false,
    });
  },
  async stagedPatch(path: string): Promise<string> {
    if (!isTauri()) return '--- demo staged patch ---';
    return invoke('staged_patch', { path });
  },
  async workdirUnits(path: string): Promise<WorkUnitFile[]> {
    if (!isTauri()) return demo.demoWorkdirUnits();
    return invoke('workdir_units', { path });
  },
  async commitBatch(path: string, commits: BatchCommit[], confirmLfs = false): Promise<CreatedCommit[]> {
    if (!isTauri()) {
      await delay(300);
      if (!confirmLfs && demoLfsUnconfirmed().length > 0) {
        throw { code: 'lfs_unconfirmed', message: 'LFS files need confirmation (demo)' };
      }
      return demo.demoCommitBatch(commits);
    }
    return invoke('commit_batch', { path, commits, confirmLfs });
  },

  async conflicts(path: string): Promise<string[]> {
    if (!isTauri()) return demo.demoConflicts();
    return invoke('conflict_list', { path });
  },
  async conflictRead(path: string, file: string): Promise<ConflictFile> {
    if (!isTauri()) return demo.demoConflictRead(file);
    return invoke('conflict_read', { path, file });
  },
  async conflictResolve(
    path: string,
    file: string,
    content: string,
    contentBase64?: string | null,
  ): Promise<void> {
    if (!isTauri()) {
      demo.resolveDemoConflict(file);
      return;
    }
    return invoke('conflict_resolve', { path, file, content, contentBase64: contentBase64 ?? null });
  },

  async bisectState(path: string): Promise<BisectState> {
    if (!isTauri()) return demo.demoBisectState();
    return invoke('bisect_state', { path });
  },
  async bisectStart(path: string, bad: string, good: string): Promise<BisectState> {
    if (!isTauri()) return demo.demoBisectStart(bad, good);
    return invoke('bisect_start', { path, bad, good });
  },
  async bisectMark(path: string, action: BisectMark, rev?: string | null): Promise<BisectState> {
    if (!isTauri()) return demo.demoBisectMark(action, rev ?? null);
    return invoke('bisect_mark', { path, action, rev: rev ?? null });
  },
  async bisectReset(path: string): Promise<BisectState> {
    if (!isTauri()) return demo.demoBisectReset();
    return invoke('bisect_reset', { path });
  },

  async termCreate(
    cwd: string,
    cols: number,
    rows: number,
    program?: string,
    args?: string[],
    env?: Record<string, string>,
  ): Promise<number> {
    if (!isTauri()) return -1;
    const id = await invoke<number>('term_create', {
      cwd,
      cols,
      rows,
      program: program ?? null,
      args: args ?? null,
      env: env ?? null,
    });
    void invoke('recent_note_terminal', { path: cwd }).catch(() => undefined);
    return id;
  },
  async aiCliModels(agentId: string, program: string): Promise<{ id: string; label: string }[]> {
    if (!isTauri()) return [];
    return invoke('ai_cli_models', { agentId, program });
  },
  async aiCliSessions(
    agentId: string,
    program: string,
    repoPath: string,
  ): Promise<CliSessionInfo[]> {
    if (!isTauri()) return [];
    return invoke('ai_cli_sessions', { agentId, program, repoPath });
  },
  async orchestraDrain(): Promise<OrchestraMessage[]> {
    if (!isTauri()) return [];
    return invoke('orchestra_drain');
  },
  async orchestraSend(message: OrchestraSend): Promise<OrchestraMessage | null> {
    if (!isTauri()) return null;
    return invoke('orchestra_send', {
      run: message.run,
      from: message.from,
      to: message.to,
      kind: message.kind,
      text: message.text ?? '',
      wake: message.wake ?? false,
      data: message.data ?? null,
    });
  },
  async orchestraHistory(run: string): Promise<OrchestraMessage[]> {
    if (!isTauri()) return [];
    return invoke('orchestra_history', { run });
  },
  async orchestraWriteFile(run: string, name: string, contents: string): Promise<string> {
    if (!isTauri()) return `demo/${run}/${name}.md`;
    return invoke('orchestra_write_file', { run, name, contents });
  },
  async pasteImageSave(repoPath: string, dataBase64: string): Promise<string> {
    if (!isTauri()) return `demo/.gitmoire/paste/paste-demo.png`;
    return invoke('paste_image_save', { repoPath, dataBase64 });
  },
  async orchestraSkillStatus(): Promise<OrchestraSkillStatus> {
    if (!isTauri()) return { installed: false, path: '' };
    return invoke('orchestra_skill_status');
  },
  async orchestraInstallSkill(): Promise<OrchestraSkillStatus> {
    if (!isTauri()) return { installed: true, path: '~/.claude/skills/gitmoire-orchestration' };
    return invoke('orchestra_install_skill');
  },
  async orchestraOpenCodePluginStatus(): Promise<OpenCodePluginStatus> {
    if (!isTauri()) return { installed: false, path: '' };
    return invoke('orchestra_opencode_plugin_status');
  },
  async orchestraInstallOpenCodePlugin(): Promise<OpenCodePluginStatus> {
    if (!isTauri()) {
      return { installed: true, path: '~/.config/opencode/plugins/gitmoire-notify' };
    }
    return invoke('orchestra_install_opencode_plugin');
  },
  async orchestraInstallCursorHooks(): Promise<void> {
    if (!isTauri()) return;
    return invoke('orchestra_install_cursor_hooks');
  },
  async termWrite(id: number, data: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('term_write', { id, data });
  },
  async termResize(id: number, cols: number, rows: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('term_resize', { id, cols, rows });
  },
  async termKill(id: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('term_kill', { id });
  },

  async watchRepo(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('watch_repo', { path });
  },
  async watchStop(): Promise<void> {
    if (!isTauri()) return;
    return invoke('watch_stop');
  },

  async credentialStore(host: string, username: string, password: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('credential_store', { host, username, password });
  },
  async setCredentialPrefs(
    sshKeyPath: string | null,
    useAgent: boolean,
    useCredentialHelper: boolean,
  ): Promise<void> {
    if (!isTauri()) return;
    return invoke('credential_prefs_set', { sshKeyPath, useAgent, useCredentialHelper });
  },
  async sshPublicKey(path: string): Promise<string> {
    if (!isTauri()) return 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5DEMO demo@gitmoire';
    return invoke('ssh_public_key', { path });
  },
  async sshKeyGenerate(path: string, comment: string): Promise<GeneratedKey> {
    if (!isTauri()) {
      return { path, publicKey: 'ssh-rsa AAAAB3NzaC1yc2EDEMO demo@gitmoire' };
    }
    return invoke('ssh_key_generate', { path, comment });
  },
  async accountList(): Promise<HostingAccount[]> {
    if (!isTauri())
      return [
        {
          host: 'github.com',
          username: 'demo-user',
          provider: 'github',
          verified: true,
          isDefault: true,
        },
      ];
    return invoke('account_list');
  },
  async accountAdd(
    host: string,
    username: string,
    provider: string,
    token: string,
    verified: boolean,
    email?: string | null,
  ): Promise<HostingAccount[]> {
    if (!isTauri()) return [{ host, username, provider, verified, email, isDefault: true }];
    return invoke('account_add', { host, username, provider, token, verified, email: email ?? null });
  },
  async accountRemove(host: string, username: string): Promise<HostingAccount[]> {
    if (!isTauri()) return [];
    return invoke('account_remove', { host, username });
  },
  async accountSetDefault(host: string, username: string): Promise<HostingAccount[]> {
    if (!isTauri()) return [];
    return invoke('account_set_default', { host, username });
  },
  async accountCheck(host: string, username: string): Promise<AccountCheckResult> {
    if (!isTauri()) {
      return {
        status: 'ok',
        expiresAt: null,
        accounts: [{ host, username, provider: 'github', verified: true, isDefault: true }],
      };
    }
    return invoke('account_check', { host, username });
  },

  async aiKeyGet(provider: string): Promise<string | null> {
    if (!isTauri()) return demoAiKeys()[provider] ?? null;
    return invoke('ai_key_get', { provider });
  },
  async aiKeySet(provider: string, key: string): Promise<void> {
    if (!isTauri()) {
      const keys = demoAiKeys();
      if (key.trim()) keys[provider] = key.trim();
      else delete keys[provider];
      demoAiKeysSave(keys);
      return;
    }
    return invoke('ai_key_set', { provider, key });
  },
  async aiKeyDelete(provider: string): Promise<void> {
    if (!isTauri()) {
      const keys = demoAiKeys();
      delete keys[provider];
      demoAiKeysSave(keys);
      return;
    }
    return invoke('ai_key_delete', { provider });
  },

  async aiCliDetect(): Promise<CliAgentInfo[]> {
    if (!isTauri()) {
      await delay(300);
      return demo.demoCliAgents;
    }
    return invoke('ai_cli_detect');
  },
  async aiCliRun(request: CliRunRequest): Promise<CliRunResult> {
    if (!isTauri()) {
      await delay(600);
      return demo.demoCliRun();
    }
    return invoke('ai_cli_run', { request });
  },
  async aiCliStream(request: CliRunRequest, handlers: HttpStreamHandlers): Promise<CliRunResult> {
    if (handlers.signal?.aborted) throw new AiAbortError();
    if (!isTauri()) {
      const result = demo.demoCliRun();
      const text = result.output || result.stdout;
      const step = Math.max(8, Math.ceil(text.length / 8));
      for (let i = 0; i < text.length; i += step) {
        await delay(40);
        if (handlers.signal?.aborted) throw new AiAbortError();
        handlers.onChunk(text.slice(i, i + step));
      }
      return result;
    }
    const streamId = `cli-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let settled = false;
    let unlistenChunk: (() => void) | null = null;
    let unlistenDone: (() => void) | null = null;
    return new Promise<CliRunResult>((resolve, reject) => {
      const cleanup = () => {
        unlistenChunk?.();
        unlistenDone?.();
        unlistenChunk = null;
        unlistenDone = null;
        handlers.signal?.removeEventListener('abort', onAbort);
      };
      const finishResolve = (value: CliRunResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const finishReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onAbort = () => {
        void invoke('ai_cli_stream_cancel', { streamId }).catch(() => undefined);
        finishReject(new AiAbortError());
      };
      handlers.signal?.addEventListener('abort', onAbort, { once: true });
      void (async () => {
        try {
          unlistenChunk = await listen('ai-cli-stream-chunk', (payload) => {
            const event = payload as { streamId?: string; chunk?: string };
            if (event.streamId !== streamId || typeof event.chunk !== 'string') return;
            if (!settled) handlers.onChunk(event.chunk);
          });
          unlistenDone = await listen('ai-cli-stream-done', (payload) => {
            const event = payload as {
              streamId?: string;
              status: number;
              cancelled: boolean;
              timedOut: boolean;
              stdout: string;
              stderr: string;
              output?: string | null;
            };
            if (event.streamId !== streamId) return;
            if (event.cancelled) {
              finishReject(new AiAbortError());
              return;
            }
            if (event.timedOut) {
              finishReject(new Error('AI CLI timed out'));
              return;
            }
            finishResolve({
              status: event.status,
              stdout: event.stdout,
              stderr: event.stderr,
              output: event.output,
            });
          });
          if (handlers.signal?.aborted) {
            finishReject(new AiAbortError());
            return;
          }
          await invoke('ai_cli_stream_start', {
            request: { ...request, streamId },
          });
        } catch (error) {
          finishReject(error);
        }
      })();
    });
  },
  async aiCliReviewStart(request: CliReviewRequest): Promise<string> {
    if (!isTauri()) {
      await delay(120);
      return `demo-review-${Date.now()}`;
    }
    return invoke('ai_cli_review_start', { request });
  },
  async aiCliReviewCancel(runId: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('ai_cli_review_cancel', { runId });
  },
  async reviewDraftsLoad(repoPath: string): Promise<unknown[]> {
    if (!isTauri()) {
      try {
        const raw = localStorage.getItem(`gitmoire-demo-reviews:${repoPath}`);
        const parsed = raw ? (JSON.parse(raw) as unknown) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return invoke('review_drafts_load', { repoPath });
  },
  async reviewDraftsSave(repoPath: string, sessions: unknown[]): Promise<void> {
    if (!isTauri()) {
      localStorage.setItem(`gitmoire-demo-reviews:${repoPath}`, JSON.stringify(sessions));
      return;
    }
    return invoke('review_drafts_save', { repoPath, sessions });
  },

  async actionRunBackground(
    cwd: string,
    program: string,
    args: string[],
    timeoutMs?: number,
  ): Promise<{ status: number; stdout: string; stderr: string }> {
    if (!isTauri()) return { status: 0, stdout: `${program} ${args.join(' ')}\n(demo)\n`, stderr: '' };
    return invoke('action_run_background', { cwd, program, args, timeoutMs: timeoutMs ?? null });
  },

  async forgeRequest(repoPath: string | null, host: string, request: HttpRequest): Promise<HttpResponse> {
    if (!isTauri()) {
      await delay(200);
      return demo.demoForgeResponse(request);
    }
    return invoke('forge_request', { repoPath, host, request });
  },
  async prCheckout(
    path: string,
    remote: string,
    sourceRef: string,
    branch: string,
    track: boolean,
  ): Promise<void> {
    if (!isTauri()) {
      await delay(300);
      return;
    }
    return invoke('pr_checkout', { path, remote, sourceRef, branch, track });
  },

  async prFetchBranch(
    path: string,
    remote: string,
    sourceRef: string,
    branch: string,
    track: boolean,
  ): Promise<void> {
    if (!isTauri()) {
      await delay(300);
      return;
    }
    return invoke('pr_fetch_branch', { path, remote, sourceRef, branch, track });
  },

  async httpRequest(request: HttpRequest): Promise<HttpResponse> {
    if (!isTauri()) {
      const res = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
      });
      return { status: res.status, body: await res.text() };
    }
    return invoke('http_request', { request });
  },
  async httpStream(request: HttpRequest, handlers: HttpStreamHandlers): Promise<HttpStreamResult> {
    if (handlers.signal?.aborted) throw new AiAbortError();
    if (!isTauri()) {
      const res = await fetch(request.url, {
        method: request.method,
        headers: request.headers,
        body: request.body,
        signal: handlers.signal,
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw Object.assign(new Error(detail || `HTTP ${res.status}`), { status: res.status });
      }
      if (res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            if (value) {
              const text = decoder.decode(value, { stream: true });
              if (text) handlers.onChunk(text);
            }
          }
          const tail = decoder.decode();
          if (tail) handlers.onChunk(tail);
        } finally {
          reader.releaseLock();
        }
      } else {
        const text = await res.text();
        if (text) handlers.onChunk(text);
      }
      return { status: res.status };
    }
    const streamId = `http-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let settled = false;
    let unlistenChunk: (() => void) | null = null;
    let unlistenDone: (() => void) | null = null;
    return new Promise<HttpStreamResult>((resolve, reject) => {
      const cleanup = () => {
        unlistenChunk?.();
        unlistenDone?.();
        unlistenChunk = null;
        unlistenDone = null;
        handlers.signal?.removeEventListener('abort', onAbort);
      };
      const finishResolve = (value: HttpStreamResult) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      };
      const finishReject = (error: unknown) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onAbort = () => {
        void invoke('http_stream_cancel', { streamId }).catch(() => undefined);
        finishReject(new AiAbortError());
      };
      handlers.signal?.addEventListener('abort', onAbort, { once: true });
      void (async () => {
        try {
          unlistenChunk = await listen('http-stream-chunk', (payload) => {
            const event = payload as { streamId?: string; chunk?: string };
            if (event.streamId !== streamId || typeof event.chunk !== 'string') return;
            if (!settled) handlers.onChunk(event.chunk);
          });
          unlistenDone = await listen('http-stream-done', (payload) => {
            const event = payload as {
              streamId?: string;
              status: number;
              error?: string | null;
              cancelled: boolean;
            };
            if (event.streamId !== streamId) return;
            if (event.cancelled) {
              finishReject(new AiAbortError());
              return;
            }
            if (event.error != null) {
              finishReject(
                Object.assign(new Error(event.error), {
                  status: event.status || undefined,
                }),
              );
              return;
            }
            finishResolve({ status: event.status });
          });
          if (handlers.signal?.aborted) {
            finishReject(new AiAbortError());
            return;
          }
          await invoke('http_stream_start', {
            request: { ...request, streamId },
          });
        } catch (error) {
          finishReject(error);
        }
      })();
    });
  },

  async cliPendingOpen(): Promise<CliRequest | null> {
    if (!isTauri()) return null;
    return invoke('cli_pending_open');
  },
  async cliStatus(): Promise<CliToolStatus | null> {
    if (!isTauri()) return demoCli;
    return invoke('cli_status');
  },
  async orchestraCliEnv(): Promise<OrchestraCliEnv | null> {
    if (!isTauri()) return null;
    return invoke('orchestra_cli');
  },
  async cliInstall(): Promise<CliToolStatus> {
    if (!isTauri()) {
      demoCli = { path: '/usr/local/bin/gitmoire', aliasPath: '/usr/local/bin/gitm' };
      return demoCli;
    }
    return invoke('cli_install');
  },
  async cliUninstall(): Promise<void> {
    if (!isTauri()) {
      demoCli = null;
      return;
    }
    return invoke('cli_uninstall');
  },
  async editorsDetect(): Promise<EditorInfo[]> {
    if (!isTauri()) {
      await delay(200);
      return demo.demoEditors;
    }
    return invoke('editors_detect');
  },
  async editorOpen(editorId: string, target: string): Promise<EditorInfo> {
    if (!isTauri()) {
      await delay(120);
      const editor = demo.demoEditors.find((e) => e.id === editorId);
      if (!editor) throw new Error(`${editorId} is not installed`);
      return editor;
    }
    return invoke('editor_open', { editorId, path: target });
  },

  async projectsList(): Promise<ProjectsState> {
    if (!isTauri()) return demo.demoProjectsState();
    return invoke('projects_list');
  },
  async projectsAddDirectory(path: string): Promise<ProjectsState> {
    if (!isTauri()) return demo.demoAddDirectory(path);
    return invoke('projects_add_directory', { path });
  },
  async projectsRemoveDirectory(id: string): Promise<ProjectsState> {
    if (!isTauri()) return demo.demoRemoveDirectory(id);
    return invoke('projects_remove_directory', { id });
  },
  async projectsScan(): Promise<DiscoveredRepo[]> {
    if (!isTauri()) {
      await delay(300);
      return demo.demoScan();
    }
    return invoke('projects_scan');
  },
  async statsIndex(path: string): Promise<IndexOutcome> {
    if (!isTauri()) {
      await delay(200);
      return (await import('./demoStats')).demoIndex();
    }
    return invoke('stats_index', { path });
  },
  async statsCancel(path: string): Promise<void> {
    if (!isTauri()) return;
    return invoke('stats_cancel', { path });
  },
  async statsRepo(path: string, query: StatsQuery): Promise<RepoStats> {
    if (!isTauri()) {
      await delay(150);
      return (await import('./demoStats')).demoRepoStats(query);
    }
    return invoke('stats_repo', { path, query });
  },
  async statsRecords(path: string, query: StatsQuery): Promise<RepoRecords> {
    if (!isTauri()) {
      await delay(150);
      return (await import('./demoStats')).demoRepoRecords(query);
    }
    return invoke('stats_records', { path, query });
  },
  async statsHistory(path: string): Promise<Milestone[]> {
    if (!isTauri()) {
      await delay(150);
      return (await import('./demoStats')).demoHistory();
    }
    return invoke('stats_history', { path });
  },
  async statsCommitTotals(paths: string[]): Promise<RepoCommitTotal[]> {
    if (!isTauri()) {
      await delay(120);
      return paths.map((path, index) => ({
        path,
        commits: (path.length * 37) % 1500,
        indexed: index < 3,
      }));
    }
    return invoke('stats_commit_totals', { paths });
  },
  async statsUser(repoPaths: string[], emails: string[], query: StatsQuery): Promise<UserStats> {
    if (!isTauri()) {
      await delay(150);
      return (await import('./demoStats')).demoUserStats(query);
    }
    return invoke('stats_user', { repoPaths, emails, query });
  },
  async agentRunRecord(run: AgentRun): Promise<void> {
    if (!isTauri()) return;
    return invoke('agent_run_record', { run });
  },
  async agentRunFinish(id: string, outcome: AgentRunOutcome, endedAt: number): Promise<void> {
    if (!isTauri()) return;
    return invoke('agent_run_finish', { id, outcome, endedAt });
  },
  async agentUsage(query: AgentRunQuery): Promise<AgentUsage> {
    if (!isTauri()) {
      await delay(150);
      return (await import('./demoStats')).demoAgentUsage(query);
    }
    return invoke('agent_usage', { query });
  },
  async projectsSetLogo(
    repoPath: string,
    dataUrl: string,
    source: RepoLogoSource,
    sourcePath: string,
  ): Promise<ProjectsState> {
    if (!isTauri()) return demo.demoSetLogo(repoPath, dataUrl, source, sourcePath);
    return invoke('projects_set_logo', { repoPath, dataUrl, source, sourcePath });
  },
  async projectsClearLogo(repoPath: string): Promise<ProjectsState> {
    if (!isTauri()) return demo.demoClearLogo(repoPath);
    return invoke('projects_clear_logo', { repoPath });
  },
  async repoImages(path: string): Promise<string[]> {
    if (!isTauri()) {
      await delay(150);
      return demo.demoRepoImages(path);
    }
    return invoke('repo_images', { path });
  },
  async imageDataUrl(path: string, repoPath?: string | null): Promise<string> {
    if (!isTauri()) {
      await delay(150);
      return demo.demoImageDataUrl(path, repoPath ?? null);
    }
    return invoke('image_data_url', { path, repoPath: repoPath ?? null });
  },
  async omarchyAvailable(): Promise<boolean> {
    if (!isTauri()) return false;
    return invoke('omarchy_available');
  },
  async omarchyTheme(): Promise<import('@/features/settings/omarchy').OmarchyTheme | null> {
    if (!isTauri()) return null;
    return invoke('omarchy_theme');
  },
  async omarchyWallpapersDataUrls(): Promise<string[]> {
    if (!isTauri()) return [];
    return invoke('omarchy_wallpapers_data_urls');
  },
};

export async function openExternal(url: string): Promise<void> {
  if (!isTauri()) {
    window.open(url, '_blank');
    return;
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
}

export async function appVersion(): Promise<string> {
  if (!isTauri()) return 'dev';
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

export async function quitApp(): Promise<void> {
  if (!isTauri()) return;
  const { exit } = await import('@tauri-apps/plugin-process');
  await exit(0);
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().toggleMaximize();
}

export async function subscribeWindowMaximized(
  onChange: (maximized: boolean) => void,
): Promise<() => void> {
  if (!isTauri()) return () => {};
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  const window = getCurrentWindow();
  const sync = async () => {
    onChange(await window.isMaximized());
  };
  await sync();
  return window.onResized(() => {
    void sync();
  });
}

export async function hideWindow(): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().hide();
}

export async function pickDirectory(title: string): Promise<string | null> {
  if (!isTauri()) {
    return window.prompt(`${title} — enter a path (demo mode)`) || null;
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const result = await open({ directory: true, multiple: false, title });
  return typeof result === 'string' ? result : null;
}

export async function pickFile(title: string, defaultPath?: string): Promise<string | null> {
  if (!isTauri()) {
    return window.prompt(`${title} — enter a path (demo mode)`) || null;
  }
  const { open } = await import('@tauri-apps/plugin-dialog');
  const result = await open({ directory: false, multiple: false, title, defaultPath });
  return typeof result === 'string' ? result : null;
}

export async function saveFileDialog(
  defaultPath: string,
  filterName: string,
  extensions: string[],
): Promise<string | null> {
  if (!isTauri()) return null;
  const { save } = await import('@tauri-apps/plugin-dialog');
  const result = await save({ defaultPath, filters: [{ name: filterName, extensions }] });
  return typeof result === 'string' ? result : null;
}
