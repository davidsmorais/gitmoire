import { Button, Spinner } from '@darkmagicstudios/design-system';
import type { StatsProgress } from '@darkmagicstudios/core';
import { repoLabel } from './dates';

const PHASE_TEXT: Record<StatsProgress['phase'], string> = {
  scanning: 'Scanning history',
  indexing: 'Indexing commits',
  measuring: 'Measuring the codebase',
};

interface IndexProgressProps {
  path: string;
  progress: StatsProgress | null;
  onCancel: () => void;
}

export function IndexProgress({ path, progress, onCancel }: IndexProgressProps) {
  const ratio = progress && progress.total > 0 ? Math.min(1, progress.done / progress.total) : null;
  return (
    <div className="flex items-center gap-3 rounded-md border border-border-subtle bg-surface-raised px-3 py-2 text-xs">
      <Spinner size={14} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-muted">
          {progress ? PHASE_TEXT[progress.phase] : 'Checking the index'} · {repoLabel(path)}
          {progress && progress.total > 0 ? ` · ${progress.done} of ${progress.total}` : ''}
        </span>
        <div className="h-1 rounded-full bg-surface-overlay">
          <div
            className="h-1 rounded-full bg-primary transition-[width]"
            style={{ width: ratio === null ? '12%' : `${ratio * 100}%` }}
          />
        </div>
      </div>
      <Button variant="ghost" size="sm" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}
