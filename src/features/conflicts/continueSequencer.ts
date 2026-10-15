import type { RepoState } from '@darkmagicstudios/core';
import { ipc, type OpOutcome } from '@/core/ipc';

const AUTO_CONTINUE: ReadonlySet<RepoState> = new Set(['rebase', 'merge']);

export async function continueSequencerAfterConflicts(path: string, state: RepoState | undefined): Promise<OpOutcome | null> {
  if (!state || !AUTO_CONTINUE.has(state)) return null;
  if (state === 'rebase') return ipc.rebaseContinue(path);
  return ipc.mergeContinue(path);
}
