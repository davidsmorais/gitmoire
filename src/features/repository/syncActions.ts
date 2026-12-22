import { failToast } from '@/shared/copy';
import { toast } from 'sonner';
import { toastOutcome } from '@/shared/toastOutcome';
import { ipc } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi, type MergePickerDirection } from '@/features/ui/store';
import { ensureRepoProfile } from '@/features/settings/profiles';
import { type ConfirmChoice, confirmChoiceDialog } from '@/components/confirm';
import {
  describePullPreview,
  pullPreviewNeedsWarning,
  pullStashMessage,
} from '@/features/repository/pullPreview';

class PullCancelled extends Error {}

const swallowPullCancel: SyncErrorHandler = (error) => error instanceof PullCancelled;

type SyncOutcome = { status: string; message: string } | void;
type SyncErrorHandler = (error: unknown) => boolean;

export async function runSyncOp(
  label: string,
  op: () => Promise<SyncOutcome>,
  onRefresh: () => Promise<void>,
  onError?: SyncErrorHandler,
): Promise<void> {
  const state = useRepo.getState();
  if (state.busy) return;
  const entryPath = state.repo?.path ?? null;
  state.setBusy(label);
  try {
    const outcome = await op();
    const stillCurrent = useRepo.getState().repo?.path === entryPath;
    if (stillCurrent && (label === 'Fetch' || label.startsWith('Pull'))) {
      useRepo.getState().markFetched();
    }
    if (outcome && 'message' in outcome) {
      toastOutcome(outcome, `${label} complete`);
    } else {
      toast.success(`${label} complete`);
    }
    if (stillCurrent) await onRefresh();
  } catch (error) {
    if (!onError?.(error)) {
      failToast(`${label}`, error);
    }
  } finally {
    useRepo.getState().setBusy(null);
  }
}

export async function runPushOp(
  label: string,
  op: () => Promise<SyncOutcome>,
  repoPath: string,
  onRefresh: () => Promise<void>,
  onError?: SyncErrorHandler,
): Promise<void> {
  if (useRepo.getState().busy) return;
  await ensureRepoProfile(repoPath);
  if (useRepo.getState().repo?.path !== repoPath) return;
  await runSyncOp(label, op, onRefresh, onError);
  if (useRepo.getState().repo?.path !== repoPath) return;
  void import('@/features/forge/store').then(({ useForge }) => useForge.getState().load(true));
}

function currentPath(): string | null {
  return useRepo.getState().repo?.path ?? null;
}

function currentRemote(): string {
  return useRepo.getState().remotes[0]?.name ?? 'origin';
}

export function fetchAllRemotes(onRefresh: () => Promise<void>): Promise<void> {
  const path = currentPath();
  if (!path) return Promise.resolve();
  const names = useRepo.getState().remotes.map((remote) => remote.name);
  return runSyncOp(
    'Fetch',
    async () => {
      for (const name of names.length > 0 ? names : ['origin']) await ipc.fetch(path, name, true, true);
    },
    onRefresh,
  );
}

export async function pullGuarded(path: string, remote: string, mode?: 'merge' | 'rebase') {
  const preview = await ipc.pullPreview(path, remote, mode);
  if (pullPreviewNeedsWarning(preview)) {
    const canStash = preview.dirtyFiles.length > 0;
    const choice = await confirmChoiceDialog({
      title: 'Pull may not go cleanly',
      description: describePullPreview(preview),
      confirmLabel: 'Pull anyway',
      alternateLabel: canStash ? 'Stash those files and pull' : undefined,
    });
    if (choice === 'cancel') throw new PullCancelled();
    if (choice === 'alternate') {
      await ipc.stashCreate(path, pullStashMessage(preview), false, preview.dirtyFiles);
    }
  }
  return ipc.pull(path, remote, mode, true);
}

export function pullWithPreview(
  onRefresh: () => Promise<void>,
  mode?: 'merge' | 'rebase',
): Promise<void> {
  const path = currentPath();
  if (!path) return Promise.resolve();
  const label = mode ? `Pull (${mode})` : 'Pull';
  return runSyncOp(label, () => pullGuarded(path, currentRemote(), mode), onRefresh, swallowPullCancel);
}

export function pullDefault(onRefresh: () => Promise<void>): Promise<void> {
  return pullWithPreview(onRefresh);
}

export function requestResetArm(): void {
  const state = useRepo.getState().repo?.state ?? 'clean';
  if (state !== 'clean') {
    toast.error(
      `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
    );
    return;
  }
  useUi.getState().openDialog('reset');
}

export function requestMergePicker(direction: MergePickerDirection): void {
  useUi.getState().openDialog('mergePicker', { direction });
}

export function pushDefault(onRefresh: () => Promise<void>): Promise<void> {
  const path = currentPath();
  if (!path) return Promise.resolve();
  return runPushOp('Push', () => ipc.push(path, currentRemote(), false, false, true), path, onRefresh);
}

export type ForcePushChoice = 'cancel' | 'lease' | 'anyway';

export async function askForcePushChoice(remote: string, branch: string | null): Promise<ForcePushChoice> {
  const ref = branch ? `${remote}/${branch}` : `the branch on ${remote}`;
  const base = {
    title: 'Force push?',
    description: `${ref} will be rewritten to match your local branch. A lease checks the remote has not moved since your last fetch; force anyway skips that check and can overwrite someone else's work.`,
    confirmLabel: 'Force push with lease',
    alternateLabel: 'Force anyway',
    destructive: true,
  };
  if (!useSettings.getState().confirmForcePush) return 'lease';
  const choice: ConfirmChoice = await confirmChoiceDialog({
    ...base,
    doNotShowAgain: {
      onChange: (hide) => {
        if (hide) useSettings.getState().setConfirmForcePush(false);
      },
    },
  });
  if (choice === 'alternate') return 'anyway';
  if (choice === 'confirm') return 'lease';
  return 'cancel';
}

export async function confirmForcePush(remote: string, branch: string | null): Promise<boolean> {
  return (await askForcePushChoice(remote, branch)) !== 'cancel';
}

export async function pushForceDefault(onRefresh: () => Promise<void>): Promise<void> {
  const path = currentPath();
  if (!path) return;
  const remote = currentRemote();
  const choice = await askForcePushChoice(remote, useRepo.getState().repo?.headBranch ?? null);
  if (choice === 'cancel') return;
  const forceAnyway = choice === 'anyway';
  return runPushOp(
    forceAnyway ? 'Push (force anyway)' : 'Push (force)',
    () => ipc.push(path, currentRemote(), true, false, true, undefined, forceAnyway),
    path,
    onRefresh,
  );
}

export function pushTagsDefault(onRefresh: () => Promise<void>): Promise<void> {
  const path = currentPath();
  if (!path) return Promise.resolve();
  return runPushOp('Push with tags', () => ipc.push(path, currentRemote(), false, true, true), path, onRefresh);
}
