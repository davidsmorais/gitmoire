import { STATUS } from '@/shared/copy';
import { useMemo } from 'react';
import { Archive, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, HoverCard, HoverCardContent, HoverCardTrigger, cn } from '@darkmagicstudios/design-system';
import { useRepo } from '@/features/repository/store';
import { toggleCommitFocus } from '@/features/commit/workingCopyActions';
import type { LaneRef } from '@darkmagicstudios/core';
import { GUTTER_GAP, laneColor, REF_COL_WIDTH } from './GraphRow';
import { laneX } from '@/features/graph/laneGeometry';
import { useGraph } from './store';
import { useUi } from '@/features/ui/store';

function fileState(file: { staged: unknown; unstaged: unknown }): string {
  if (file.unstaged === 'untracked') return 'untracked';
  if (file.staged) return 'staged';
  return 'modified';
}

export function WipRow({
  gutterWidth,
  contentWidth,
  laneWidth,
  headLane,
  passing = [],
  headDirectlyBelow = false,
  showRefs = true,
  refWidth = REF_COL_WIDTH,
}: {
  gutterWidth: number;
  contentWidth?: number;
  laneWidth: number;
  headLane: number;
  passing?: readonly LaneRef[];
  headDirectlyBelow?: boolean;
  showRefs?: boolean;
  refWidth?: number;
}) {
  const status = useRepo((s) => s.status);
  const conflicts = useRepo((s) => s.conflicts);
  const select = useGraph((s) => s.select);
  const selectedOid = useGraph((s) => s.selectedOid);
  const closeCenterDiff = useUi((s) => s.closeCenterDiff);
  const openDialog = useUi((s) => s.openDialog);

  const counts = useMemo(() => {
    const files = status?.files ?? [];
    const untracked = files.filter((f) => f.unstaged === 'untracked').length;
    const staged = files.filter((f) => f.staged).length;
    const modified = files.filter((f) => f.unstaged && f.unstaged !== 'untracked').length;
    return { total: files.length, staged, modified, untracked, conflicted: conflicts.length };
  }, [status, conflicts]);

  if (counts.total === 0) return null;

  const focusWorkingCopy = () => {
    if (useUi.getState().resetPending) {
      toast.info('Reset is armed — click a commit to finish the reset');
      return;
    }
    select(null);
    closeCenterDiff();
  };

  const focusWorkingCopyAndCommit = () => {
    focusWorkingCopy();
    toggleCommitFocus();
  };

  const stashAll = (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    openDialog('createStash');
  };

  const files = status?.files ?? [];
  const x = (lane: number) => laneX(lane, laneWidth);
  const nx = Math.min(x(headLane), (contentWidth ?? gutterWidth) - 10 - 1);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${counts.total} uncommitted file change${counts.total === 1 ? '' : 's'} — view working copy`}
      onClick={focusWorkingCopy}
      onKeyDown={(e) => {
        if (e.key === 'Enter') focusWorkingCopyAndCommit();
        else if (e.key === ' ') focusWorkingCopy();
      }}
      className={cn(
        'glass-bar sticky top-0 z-10 flex h-9 cursor-pointer select-none items-center gap-2 border-b border-dashed border-primary/40 pr-4 text-sm',
        showRefs ? 'pl-1' : 'pl-4',
        'transition-colors hover:bg-primary/10',
        selectedOid === null && 'bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--primary))]',
      )}
    >
      {showRefs && <span className="h-full shrink-0" style={{ width: refWidth }} />}
      <svg width={gutterWidth} height={36} className="shrink-0" style={{ marginRight: GUTTER_GAP }} aria-hidden>
        <g style={{ transform: 'translateX(calc(var(--graph-pan, 0px) * -1))' }}>
          {passing.map((p) => (
            <line
              key={`p${p.lane}`}
              x1={x(p.lane)}
              y1={0}
              x2={x(p.lane)}
              y2={36}
              stroke={laneColor(p.color)}
              strokeWidth={2}
            />
          ))}
          {headDirectlyBelow && (
            <line
              x1={nx}
              y1={18}
              x2={nx}
              y2={36}
              stroke="hsl(var(--primary))"
              strokeWidth={2}
              strokeDasharray="3 3"
            />
          )}
          <circle
            cx={nx}
            cy={18}
            r={4.5}
            fill="hsl(var(--surface))"
            stroke="hsl(var(--primary))"
            strokeWidth={2}
            strokeDasharray="3 2.5"
          />
        </g>
      </svg>
      <Pencil className="size-3.5 shrink-0 text-primary" />
      <span className="font-mono text-xs text-primary">{STATUS.wip}</span>
      <HoverCard openDelay={200} closeDelay={120}>
        <HoverCardTrigger asChild>
          <span className="min-w-0 truncate text-muted">
            {counts.total} uncommitted change{counts.total === 1 ? '' : 's'}
          </span>
        </HoverCardTrigger>
        <HoverCardContent align="start" className="w-80">
          <p className="mb-2 text-xs font-medium text-foreground">
            {counts.total} uncommitted change{counts.total === 1 ? '' : 's'}
          </p>
          <ul className="flex flex-col gap-1 font-mono text-xs">
            {files.slice(0, 8).map((file) => (
              <li key={file.path} className="flex min-w-0 items-baseline justify-between gap-2">
                <span className="min-w-0 flex-1 truncate text-muted" title={file.path}>
                  {file.path}
                </span>
                <Badge tone="neutral">{fileState(file)}</Badge>
              </li>
            ))}
            {files.length > 8 && <li className="text-muted">+{files.length - 8} more</li>}
          </ul>
        </HoverCardContent>
      </HoverCard>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {counts.conflicted > 0 && <Badge tone="danger">{counts.conflicted} conflicted</Badge>}
        {counts.staged > 0 && <Badge tone="success">{counts.staged} staged</Badge>}
        {counts.modified > 0 && <Badge tone="info">{counts.modified} modified</Badge>}
        {counts.untracked > 0 && <Badge tone="neutral">{counts.untracked} untracked</Badge>}
        <button
          type="button"
          onClick={stashAll}
          className="flex items-center gap-1 rounded-md border border-primary/40 px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
        >
          <Archive className="size-3" /> Stash
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            focusWorkingCopy();
          }}
          className="rounded-md border border-primary/40 px-2 py-0.5 text-[11px] font-medium text-primary transition-colors hover:bg-primary/10"
        >
          View changes
        </button>
      </span>
    </div>
  );
}
