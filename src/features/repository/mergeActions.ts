import { toast } from 'sonner';
import { toastOutcome } from '@/shared/toastOutcome';
import { ipc, type OpOutcome } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useUndo } from '@/features/history/undoStore';

const outcomeOk = (result: unknown) => {
  const status = (result as { status?: string } | undefined)?.status;
  return status === undefined || status === 'ok' || status === 'fast_forward';
};

export function mergeDirtyAbort(): boolean {
  return (useRepo.getState().status?.files.length ?? 0) > 0;
}

export async function runMergeSequence(source: string, target: string, noFf: boolean): Promise<boolean> {
  const path = useRepo.getState().repo?.path;
  if (!path) return false;
  try {
    const info = await ipc.repoInfo(path);
    if (info.headBranch !== target) {
      await useUndo.getState().tracked({
        path,
        kind: 'checkout',
        label: `Checkout ${target}`,
        action: () => ipc.checkout(path, target),
      });
    }
  } catch (error) {
    toast.error(`Merge failed: ${(error as { message?: string }).message ?? error}`);
    return false;
  }
  try {
    const result = (await useUndo.getState().tracked({
      path,
      kind: 'merge',
      label: `Merge ${source} into ${target}`,
      action: () => ipc.merge(path, source, noFf),
      shouldRecord: outcomeOk,
    })) as OpOutcome | undefined;
    toastOutcome(result, `Merge ${source} into ${target} done`);
  } catch (error) {
    toast.error(`Merge ${source} into ${target} failed: ${(error as { message?: string }).message ?? error}`);
    return false;
  }
  return true;
}
