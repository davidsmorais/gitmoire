import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { useCommitDraft } from '@/features/commit/draftStore';

export async function abortMergeFlow(path: string): Promise<void> {
  const ok = await confirmDialog({
    title: 'Abort merge?',
    description: 'This resets the working copy to the state before the merge started.',
    confirmLabel: 'Abort merge',
    destructive: true,
  });
  if (!ok) return;
  try {
    await ipc.mergeAbort(path);
  } catch (error) {
    toast.error(`Abort failed: ${(error as { message?: string }).message ?? error}`);
    return;
  }
  toast.success('Merge aborted');
  useCommitDraft.getState().setDraft(path, '');
  try {
    await useRepo.getState().refresh();
    await useGraph.getState().reload(path);
  } catch (error) {
    toast.error(`Refresh failed: ${(error as { message?: string }).message ?? error}`);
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
    toast.error(`Abort failed: ${(error as { message?: string }).message ?? error}`);
    return;
  }
  toast.success('Rebase aborted');
  try {
    await useRepo.getState().refresh();
    await useGraph.getState().reload(path);
  } catch (error) {
    toast.error(`Refresh failed: ${(error as { message?: string }).message ?? error}`);
  }
}
