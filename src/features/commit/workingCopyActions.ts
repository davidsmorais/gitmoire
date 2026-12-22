import { joinCommitMessage } from '@darkmagicstudios/core';
import { failToast } from '@/shared/copy';
import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { confirmGuarded } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { useAiWork } from '@/features/ai/workStore';
import { useSettings } from '@/features/settings/store';
import { ensureRepoProfile } from '@/features/settings/profiles';
import { useUi } from '@/features/ui/store';
import { captureDiscardUndo, useUndo } from '@/features/history/undoStore';
import { modKey } from '@/shared/utils';
import { useCommitDraft } from '@/features/commit/draftStore';
import { amendWithLfsGuard, commitWithLfsGuard } from '@/features/commit/lfsGuard';

export async function stageAllChanges(): Promise<void> {
  if (useRepo.getState().busy) return;
  const path = useRepo.getState().repo?.path;
  if (!path) return;
  try {
    await ipc.stageAll(path);
    if (useRepo.getState().repo?.path !== path) return;
    await useRepo.getState().refreshStatus();
    await useRepo.getState().refreshLfs();
  } catch (error) {
    failToast('Stage all', error);
  }
}

function unstagedCount(): number {
  const state = useRepo.getState();
  const conflicted = new Set(state.conflicts);
  return (state.status?.files ?? []).filter((file) => file.unstaged && !conflicted.has(file.path)).length;
}

async function discardAllUnstaged(path: string): Promise<void> {
  const submodules = useRepo.getState().submodules;
  const isSubmodule = (file: string) => submodules.some((s) => s.path === file);
  const before = unstagedCount();
  try {
    let remaining: string[] = [];
    await captureDiscardUndo(path, 'Discard all unstaged', async () => {
      remaining = await ipc.discardAll(path);
    });
    if (useRepo.getState().repo?.path !== path) return;
    await useRepo.getState().refreshStatus();
    await useRepo.getState().refreshLfs();
    if (remaining.length > 0) {
      const submoduleCount = remaining.filter(isSubmodule).length;
      const listed = remaining.slice(0, 3).join(', ') + (remaining.length > 3 ? ` +${remaining.length - 3} more` : '');
      toast.error(
        submoduleCount > 0
          ? `${remaining.length} change${remaining.length === 1 ? '' : 's'} could not be discarded (${listed}). Submodule changes must be discarded inside the submodule repository.`
          : `${remaining.length} change${remaining.length === 1 ? '' : 's'} could not be discarded: ${listed}`,
      );
    } else if (before > 0) {
      toast.success(`Discarded ${before} change${before === 1 ? '' : 's'}`);
    }
  } catch (error) {
    failToast('Discard all', error);
  }
}

export function requestDiscardAllUnstaged(): Promise<void> {
  const path = useRepo.getState().repo?.path;
  if (!path) return Promise.resolve();
  const count = unstagedCount();
  if (count === 0) {
    toast.info('Working tree clean — nothing to discard');
    return Promise.resolve();
  }
  return confirmGuarded(
    {
      title: `Discard all ${count} change${count === 1 ? '' : 's'}?`,
      description:
        `Every unstaged change will be reverted and untracked files will be removed. Use ${modKey()}+Z to restore what the snapshot captured.`,
      confirmLabel: 'Discard all',
      destructive: true,
    },
    {
      confirmEnabled: () => useSettings.getState().confirmDiscardUnstaged,
      onDismiss: () => useSettings.getState().setConfirmDiscardUnstaged(false),
    },
  ).then((ok) => {
    if (ok && useRepo.getState().repo?.path === path) void discardAllUnstaged(path);
  });
}

export function toggleCommitFocus(): void {
  const ui = useUi.getState();
  if (!ui.inspectorOpen) ui.toggleInspector();
  ui.focusCommit();
}

export async function populateAmendMessage(path: string): Promise<void> {
  const headOid = useRepo.getState().repo?.headOid;
  if (!headOid) return;
  try {
    const info = await ipc.commitInfo(path, headOid);
    if (useCommitDraft.getState().amendFor !== path) return;
    const message = info.body ? `${info.summary}\n\n${info.body}` : info.summary;
    useCommitDraft.getState().setDraft(path, message);
  } catch {
    return;
  }
}

export function toggleAmend(): void {
  const path = useRepo.getState().repo?.path;
  if (!path) return;
  const amending = useCommitDraft.getState().amendFor === path;
  useCommitDraft.getState().setAmend(path, !amending);
  if (!amending) void populateAmendMessage(path);
}

export async function applyQuickCommit(
  repoPath: string | null,
  quickCommit: { summary: string; body: string; id?: string; scope?: 'global' | 'repo' },
  onRefresh: () => Promise<void>,
): Promise<void> {
  if (!repoPath) {
    toast.error('No repository open — open a repository to apply a quick commit');
    return;
  }
  const trimmedSummary = quickCommit.summary.trim();
  if (!trimmedSummary) {
    toast.error('Quick commit has no summary — nothing to commit');
    return;
  }
  const current = useRepo.getState();
  let repoState = current.repo?.path === repoPath ? (current.repo?.state ?? 'clean') : 'clean';
  let conflictPaths = current.repo?.path === repoPath ? current.conflicts : [];
  let fileCount = current.repo?.path === repoPath ? (current.status?.files.length ?? 0) : 0;
  if (current.repo?.path !== repoPath) {
    try {
      const [info, status, conflicts] = await Promise.all([
        ipc.repoInfo(repoPath),
        ipc.status(repoPath),
        ipc.conflicts(repoPath),
      ]);
      repoState = info.state;
      conflictPaths = conflicts;
      fileCount = status.files.length;
    } catch (error) {
      failToast('Quick commit', error);
      return;
    }
  }
  if (repoState === 'merge' || repoState === 'rebase') {
    toast.warning(`Quick commit blocked while the repository is ${repoState}`);
    return;
  }
  if (conflictPaths.length > 0) {
    toast.warning('Resolve conflicts before applying a quick commit');
    return;
  }
  if (fileCount === 0) {
    toast.info('Working tree clean — nothing to commit');
    return;
  }
  try {
    await ensureRepoProfile(repoPath);
    await ipc.stageAll(repoPath);
    const text = joinCommitMessage(trimmedSummary, quickCommit.body.trim());
    const runHooks = useSettings.getState().effectiveRunHooks(repoPath);
    const firstLine = trimmedSummary.slice(0, 50);
    await useUndo.getState().tracked({
      path: repoPath,
      kind: 'commit',
      label: `Quick commit "${firstLine}"`,
      action: () => commitWithLfsGuard(repoPath, text, runHooks),
    });
    useCommitDraft.getState().pushHistory(repoPath, text);
    void useRepo.getState().refreshLfs();
    toast.success('Committed with quick commit');
    if (quickCommit.id) {
      useSettings
        .getState()
        .bumpQuickCommitUsage(quickCommit.id, quickCommit.scope === 'repo' ? repoPath : null);
    }
    useAiWork.getState().setReview(repoPath, null);
    await onRefresh();
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'hook_failed') throw error;
    failToast('Quick commit', error);
  }
}

export async function yoloAmend(onRefresh: () => Promise<void>): Promise<void> {
  if (useRepo.getState().busy) return;
  const state = useRepo.getState();
  const path = state.repo?.path;
  if (!path) return;
  const head = state.branches.find((b) => !b.isRemote && b.isHead);
  if (head?.upstream && head.ahead > 0) {
    toast.warning(
      `Yolo blocked — ${head.name} is ${head.ahead} commit${head.ahead === 1 ? '' : 's'} ahead of ${head.upstream}; amending would rewrite published history`,
    );
    return;
  }
  try {
    await useUndo.getState().tracked({
      path,
      kind: 'commit',
      label: 'Yolo amend (no-verify)',
      action: () => amendWithLfsGuard(path, null, true, false),
    });
    if (useRepo.getState().repo?.path !== path) return;
    void useRepo.getState().refreshLfs();
    toast.success('Amended HEAD (hooks skipped)');
    await onRefresh();
  } catch (error) {
    failToast('Yolo amend', error);
  }
}
