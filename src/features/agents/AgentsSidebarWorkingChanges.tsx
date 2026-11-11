import type { WorkingStatFile, WorkingStatKind } from '@darkmagicstudios/core';
import { cn, Spinner } from '@darkmagicstudios/design-system';
import { toast } from 'sonner';
import { useRepo } from '@/features/repository/store';
import { navigateToRepo } from '@/features/repository/repoNavigate';
import { useUi } from '@/features/ui/store';
import { useWorkingStat } from './useWorkingStat';
import { WorkingStatCounts } from './WorkingStatCounts';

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

/** Opens the repo (if needed), switches to the repository view and shows the file's working-tree diff. */
export async function openWorkingFileDiff(repoPath: string, file: Pick<WorkingStatFile, 'path' | 'staged' | 'unstaged'>): Promise<void> {
  const repo = useRepo.getState();
  if (repo.repo?.path !== repoPath) {
    try {
      await repo.open(repoPath);
    } catch (error) {
      toast.error(`Could not open: ${(error as { message?: string }).message ?? error}`);
      return;
    }
  }
  navigateToRepo();
  const target = { path: file.path, staged: file.staged && !file.unstaged };
  const ui = useUi.getState();
  ui.selectFile(target);
  ui.openCenterDiff(target);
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
    <ul className="py-1">
      {stat.files.map((file) => {
        const { name, dir } = splitFilePath(file.path);
        return (
          <li key={file.path}>
            <button
              type="button"
              title={file.path}
              onClick={() => void openWorkingFileDiff(repoPath, file)}
              className="flex h-7 w-full items-center gap-2 px-3 text-left text-xs hover:bg-surface-raised/60"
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
          </li>
        );
      })}
    </ul>
  );
}
