import { toast } from 'sonner';
import { ipc } from '@/core/ipc';
import { useUndo } from '@/features/history/undoStore';

const DELETE_BATCH_SIZE = 5;

export interface BatchBranch {
  name: string;
  targetOid?: string | null;
}

export interface BranchDeleteResult {
  deleted: string[];
  failed: { name: string; message: string }[];
}

const outcomeOk = (result: unknown) => {
  const status = (result as { status?: string } | undefined)?.status;
  return status === undefined || status === 'ok' || status === 'fast_forward';
};

export async function deleteBranchesBatch(
  path: string,
  branches: BatchBranch[],
  onProgress?: (done: number, total: number) => void,
): Promise<BranchDeleteResult> {
  const total = branches.length;
  const deleted: string[] = [];
  const failed: { name: string; message: string }[] = [];
  let done = 0;
  for (let i = 0; i < total; i += DELETE_BATCH_SIZE) {
    const batch = branches.slice(i, i + DELETE_BATCH_SIZE);
    const results = await Promise.all(
      batch.map(async (branch) => {
        try {
          await useUndo.getState().tracked({
            path,
            kind: 'branchDelete',
            label: `Delete branch ${branch.name}`,
            extra: {
              branch: branch.name,
              ...(branch.targetOid ? { oid: branch.targetOid } : {}),
            },
            action: () => ipc.deleteBranch(path, branch.name, false),
            shouldRecord: outcomeOk,
          });
          return { name: branch.name, ok: true as const };
        } catch (error) {
          return {
            name: branch.name,
            ok: false as const,
            message: (error as { message?: string }).message ?? String(error),
          };
        }
      }),
    );
    for (const result of results) {
      if (result.ok) deleted.push(result.name);
      else failed.push({ name: result.name, message: result.message });
    }
    done += batch.length;
    onProgress?.(Math.min(done, total), total);
  }
  return { deleted, failed };
}

export function toastBranchDeleteResult(result: BranchDeleteResult): void {
  if (result.deleted.length > 0) {
    toast.success(`Deleted ${result.deleted.length} branch${result.deleted.length === 1 ? '' : 'es'}`);
  }
  for (const failure of result.failed) {
    toast.error(`Could not delete ${failure.name}: ${failure.message}`);
  }
}
