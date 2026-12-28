import { ipc, type OpOutcome } from '@/core/ipc';
import { useUndo } from '@/features/history/undoStore';

export async function continueInteractiveRebase(path: string): Promise<OpOutcome> {
  const outcome = await ipc.rebaseContinue(path);
  if (outcome.status === 'ok' && outcome.undoToken) {
    const afterInfo = await ipc.repoInfo(path);
    useUndo.getState().recordHeadUndo(
      path,
      'rebase',
      'Rebase',
      {
        headRef: afterInfo.headBranch ?? null,
        headOid: outcome.undoToken,
        detached: afterInfo.isDetached,
      },
      {
        headRef: afterInfo.headBranch ?? null,
        headOid: afterInfo.headOid ?? null,
        detached: afterInfo.isDetached,
      },
    );
  }
  return outcome;
}
