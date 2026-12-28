import type { WorkingStatFile, WorkingStatKind } from '@darkmagicstudios/core';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button, Hint, Spinner, cn } from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { failToast } from '@/shared/copy';
import { captureDiscardUndo } from '@/features/history/undoStore';
import { modKey } from '@/shared/utils';
import { useWorkingStat } from './useWorkingStat';
import { WorkingStatCounts } from './WorkingStatCounts';
import { useAgentsFilePreview } from './filePreview';
import { openWorkingFileDiff } from './openRowTarget';
import { refreshAgentGit } from './refreshAgentGit';
import { AgentsCommitPanel } from './AgentsCommitPanel';

const STATUS_LETTER: Record<WorkingStatKind, string> = {
  new: 'A',
  modified: 'M',
  deleted: 'D',
  renamed: 'R',
};

const STATUS_TONE: Record<WorkingStatKind, string> = {
  new: 'text-success',
  modified: 'text-info',
  deleted: 'text-danger',
  renamed: 'text-warning',
};

export function splitFilePath(path: string): { name: string; dir: string } {
  const i = path.lastIndexOf('/');
  return i < 0 ? { name: path, dir: '' } : { name: path.slice(i + 1), dir: path.slice(0, i) };
}

function openWorkingFile(repoPath: string, file: WorkingStatFile): void {
  if (file.isBinary || file.status === 'deleted') {
    void openWorkingFileDiff(repoPath, file);
    return;
  }
  useAgentsFilePreview.getState().open({
    repoPath,
    file: file.path,
    staged: file.staged,
    unstaged: file.unstaged,
  });
}

async function toggleStage(repoPath: string, file: WorkingStatFile): Promise<void> {
  try {
    if (file.unstaged) await ipc.stageFile(repoPath, file.path);
    else await ipc.unstageFile(repoPath, file.path);
    await refreshAgentGit(repoPath);
  } catch (error) {
    failToast(file.unstaged ? 'Stage' : 'Unstage', error);
  }
}

async function discardOne(repoPath: string, file: WorkingStatFile): Promise<void> {
  const ok = await confirmDialog({
    title: 'Discard changes?',
    description: file.staged
      ? `The file goes back to the last commit — staged and unstaged changes are both reverted. Use ${modKey()}+Z to undo.`
      : file.status === 'new'
        ? `This file is new — discarding removes it from the working tree. Use ${modKey()}+Z to restore it.`
        : `All changes in this file will be reverted. Use ${modKey()}+Z to undo and restore from the snapshot.`,
    path: file.path,
    confirmLabel: 'Discard',
    destructive: true,
  });
  if (!ok) return;
  try {
    let clean = false;
    await captureDiscardUndo(
      repoPath,
      file.staged ? `Discard staged ${file.path}` : `Discard ${file.path}`,
      async () => {
        clean = file.staged
          ? await ipc.discardStagedFile(repoPath, file.path)
          : await ipc.discardFile(repoPath, file.path);
      },
    );
    await refreshAgentGit(repoPath);
    if (!clean) {
      toast.error(`Could not discard "${file.path}" — the change is still present.`);
    }
  } catch (error) {
    failToast('Discard', error);
  }
}

export function AgentsSidebarWorkingChanges({ repoPath }: { repoPath: string | null }) {
  const { stat, loading, error } = useWorkingStat(repoPath);

  if (!repoPath) {
    return <p className="px-3 py-3 text-[11px] leading-relaxed text-faint">Select a repository to see its changes.</p>;
  }
  if (!stat) {
    if (error) return <p className="px-3 py-3 text-[11px] text-danger">{error}</p>;
    return (
      <div className="flex items-center gap-2 px-3 py-3 text-[11px] text-faint">
        {loading && <Spinner className="size-3" />}
        <span>{loading ? 'Reading changes…' : 'No data yet.'}</span>
      </div>
    );
  }
  if (stat.files.length === 0) {
    return <p className="px-3 py-3 text-[11px] text-faint">Working tree clean.</p>;
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <ul className="min-h-0 flex-1 overflow-y-auto py-1">
        {stat.files.map((file) => {
          const { name, dir } = splitFilePath(file.path);
          return (
            <li key={file.path}>
              <div className="group/row relative flex items-center">
                <button
                  type="button"
                  title={file.path}
                  onClick={() => openWorkingFile(repoPath, file)}
                  className="flex h-7 w-full items-center gap-2 pl-3 pr-16 text-left text-xs hover:bg-surface-raised/60"
                >
                  <span className={cn('w-3 shrink-0 text-center font-mono text-[11px] font-semibold', STATUS_TONE[file.status])}>
                    {STATUS_LETTER[file.status]}
                  </span>
                  <span
                    className={cn('size-1.5 shrink-0 rounded-full', file.staged ? 'bg-success' : 'border border-faint')}
                    title={file.staged && file.unstaged ? 'Staged and unstaged' : file.staged ? 'Staged' : 'Unstaged'}
                  />
                  <span className="min-w-0 flex-1 truncate">
                    {name}
                    {dir && <span className="ml-1.5 text-[10px] text-faint">{dir}</span>}
                  </span>
                  {file.isBinary ? (
                    <span className="shrink-0 font-mono text-[10px] text-faint">bin</span>
                  ) : (
                    <WorkingStatCounts additions={file.additions} deletions={file.deletions} />
                  )}
                </button>
                <span className="absolute inset-y-0 right-1 flex items-center gap-0.5 rounded-md bg-surface-raised pl-1 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
                  <Hint label={file.unstaged ? 'Stage changes' : 'Unstage changes'}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-6"
                      aria-label={file.unstaged ? `Stage ${file.path}` : `Unstage ${file.path}`}
                      onClick={() => void toggleStage(repoPath, file)}
                    >
                      {file.unstaged ? <Plus className="size-3" /> : <Minus className="size-3" />}
                    </Button>
                  </Hint>
                  <Hint label="Discard changes">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="size-6 text-danger hover:text-danger"
                      aria-label={`Discard ${file.path}`}
                      onClick={() => void discardOne(repoPath, file)}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </Hint>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <AgentsCommitPanel repoPath={repoPath} files={stat.files} />
    </div>
  );
}
