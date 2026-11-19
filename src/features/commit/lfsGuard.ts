import { confirmDialog } from '@/components/confirm';
import { ipc } from '@/core/ipc';

const MAX_LISTED = 5;

const isUnconfirmed = (error: unknown): boolean =>
  (error as { code?: string } | null)?.code === 'lfs_unconfirmed';

const confirmRawBlobs = async (path: string): Promise<boolean> => {
  const paths = await ipc.lfsUnconfirmed(path).catch(() => [] as string[]);
  const listed = paths.slice(0, MAX_LISTED).join('\n');
  const extra = paths.length > MAX_LISTED ? `\n…and ${paths.length - MAX_LISTED} more` : '';
  const count = paths.length;
  return confirmDialog({
    title: `Commit ${count} LFS ${count === 1 ? 'file' : 'files'} as raw blobs?`,
    description: `The repository will store the raw content instead of LFS pointers.${listed ? `\n\n${listed}${extra}` : ''}`,
    confirmLabel: 'Commit anyway',
    destructive: true,
  });
};

export const commitWithLfsGuard = async (path: string, message: string, runHooks: boolean): Promise<string> => {
  try {
    return await ipc.commit(path, message, runHooks);
  } catch (error) {
    if (!isUnconfirmed(error)) throw error;
    if (!(await confirmRawBlobs(path))) throw error;
    return ipc.commit(path, message, runHooks, true);
  }
};

export const amendWithLfsGuard = async (
  path: string,
  message: string | null,
  noVerify: boolean,
  runHooks: boolean,
): Promise<string> => {
  try {
    return await ipc.amend(path, message, noVerify, runHooks);
  } catch (error) {
    if (!isUnconfirmed(error)) throw error;
    if (!(await confirmRawBlobs(path))) throw error;
    return ipc.amend(path, message, noVerify, runHooks, true);
  }
};
