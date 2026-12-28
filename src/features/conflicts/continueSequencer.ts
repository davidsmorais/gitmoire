import type { RepoState } from '@darkmagicstudios/core';
import { ipc, type OpOutcome } from '@/core/ipc';
import { continueInteractiveRebase } from '@/features/history/rebaseContinue';
import { useUndo } from '@/features/history/undoStore';

const AUTO_CONTINUE: ReadonlySet<RepoState> = new Set(['rebase', 'merge', 'cherrypick']);

export async function continueCherryPick(path: string): Promise<OpOutcome> {
  return (await useUndo.getState().tracked({
    path,
    kind: 'cherryPick',
    label: 'Continue cherry-pick',
    action: () => ipc.cherryPickContinue(path),
    shouldRecord: (r) => (r as OpOutcome | undefined)?.status === 'ok',
  })) as OpOutcome;
}

export async function continueSequencerAfterConflicts(path: string, state: RepoState | undefined): Promise<OpOutcome | null> {
  if (!state || !AUTO_CONTINUE.has(state)) return null;
  if (state === 'rebase') return continueInteractiveRebase(path);
  if (state === 'cherrypick') return continueCherryPick(path);
  return ipc.mergeContinue(path);
}
