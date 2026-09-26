import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { useUndo } from '@/features/history/undoStore';
import { useCommitDraft } from '@/features/commit/draftStore';

export async function stageAllChanges(): Promise<void> {
  if (useRepo.getState().busy) return;
  const path = useRepo.getState().repo?.path;
  if (!path) return;
  try {
    await ipc.stageAll(path);
    if (useRepo.getState().repo?.path !== path) return;
    await useRepo.getState().refreshStatus();
  } catch (error) {
    toast.error(`Stage all failed: ${(error as { message?: string }).message ?? error}`);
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
    const remaining = await ipc.discardAll(path);
    if (useRepo.getState().repo?.path !== path) return;
    await useRepo.getState().refreshStatus();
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
    toast.error(`Discard all failed: ${(error as { message?: string }).message ?? error}`);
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
  return confirmDialog({
    title: `Discard all ${count} change${count === 1 ? '' : 's'}?`,
    description:
      'Every unstaged change will be reverted and untracked files will be deleted. This cannot be undone — not even with ⌘Z.',
    confirmLabel: 'Discard all',
    destructive: true,
  }).then((ok) => {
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
      action: () => ipc.amend(path, null, true),
    });
    if (useRepo.getState().repo?.path !== path) return;
    toast.success('Amended HEAD (hooks skipped)');
    await onRefresh();
  } catch (error) {
    toast.error(`Yolo amend failed: ${(error as { message?: string }).message ?? error}`);
  }
}
