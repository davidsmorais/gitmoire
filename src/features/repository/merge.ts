import { failToast } from '@/shared/copy';
import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { useCommitDraft } from '@/features/commit/draftStore';

export async function abortMergeFlow(path: string): Promise<void> {
  const operation = useRepo.getState().repo?.state === 'cherrypick' ? 'cherry-pick' : 'merge';
  const ok = await confirmDialog({
    title: `Abort ${operation}?`,
    description: 'This discards the unresolved changes and any queued commits. Completed commits are kept.',
    confirmLabel: `Abort ${operation}`,
    destructive: true,
  });
  if (!ok) return;
  try {
    await ipc.mergeAbort(path);
  } catch (error) {
    failToast('Abort', error);
    return;
  }
  toast.success(operation === 'merge' ? 'Merge aborted' : 'Cherry-pick aborted');
  useCommitDraft.getState().setDraft(path, '');
  try {
    await useRepo.getState().refresh();
    await useGraph.getState().reload(path);
  } catch (error) {
    failToast('Refresh', error);
  }
}

export async function abortRebaseFlow(path: string): Promise<void> {
  const ok = await confirmDialog({
    title: 'Abort rebase?',
    description:
      'This rewinds the branch to where it was before the rebase started. Commits made during the rebase are discarded.',
    confirmLabel: 'Abort rebase',
    destructive: true,
  });
  if (!ok) return;
  try {
    await ipc.rebaseAbort(path);
  } catch (error) {
    failToast('Abort', error);
    return;
  }
  toast.success('Rebase aborted');
  try {
    await useRepo.getState().refresh();
    await useGraph.getState().reload(path);
  } catch (error) {
    failToast('Refresh', error);
  }
}
