import { confirmDialog } from '@/components/confirm';
import { ipc } from '@/core/ipc';
import type { BatchCommit } from '@darkmagicstudios/core';

const MAX_LISTED = 5;

export const LFS_CANCELLED_CODE = 'lfs_cancelled';

const isUnconfirmed = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'lfs_unconfirmed';

const cancelled = (): Error => Object.assign(new Error('LFS commit cancelled'), { code: LFS_CANCELLED_CODE });

export const confirmRawBlobs = async (path: string): Promise<boolean> => {
  const paths = await ipc.lfsUnconfirmed(path).catch(() => [] as string[]);
  const count = paths.length;
  const listed = paths.slice(0, MAX_LISTED).join('\n');
  const extra = count > MAX_LISTED ? `\n…and ${count - MAX_LISTED} more` : '';
  const title =
    count > 0
      ? `Commit ${count} LFS ${count === 1 ? 'file' : 'files'} as raw blobs?`
      : 'Commit LFS files as raw blobs?';
  return confirmDialog({
    title,
    description: `The repository will store the raw content instead of LFS pointers.${listed ? `\n\n${listed}${extra}` : ''}`,
    confirmLabel: 'Commit anyway',
    destructive: true,
  });
};

/**
 * Runs `run` without confirmation. If the engine reports unconfirmed raw LFS blobs,
 * asks the user once and retries with confirmation. Cancelling throws a quiet
 * `lfs_cancelled` error that the failure toast ignores.
 */
const withLfsGuard = async <T>(path: string, run: (confirmLfs: boolean) => Promise<T>): Promise<T> => {
  try {
    return await run(false);
  } catch (error) {
    if (!isUnconfirmed(error)) throw error;
    if (!(await confirmRawBlobs(path))) throw cancelled();
    return run(true);
  }
};

export const commitWithLfsGuard = (path: string, message: string, runHooks: boolean): Promise<string> =>
  withLfsGuard(path, (confirmLfs) => ipc.commit(path, message, runHooks, confirmLfs));

export const amendWithLfsGuard = (
  path: string,
  message: string | null,
  noVerify: boolean,
  runHooks: boolean,
  retag = false,
): Promise<string> =>
  withLfsGuard(path, (confirmLfs) => ipc.amend(path, message, noVerify, runHooks, confirmLfs, retag));

export const commitBatchWithLfsGuard = (path: string, commits: BatchCommit[]) =>
  withLfsGuard(path, (confirmLfs) => ipc.commitBatch(path, commits, confirmLfs));
