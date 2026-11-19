import { formatCompact, formatDuration, type Milestone } from '@darkmagicstudios/core';
import { formatDay } from './dates';
import { ShowMore, useSectionLimit } from './ShowMore';

const numberText = (milestone: Milestone): string | null => {
  if (milestone.value === null) return null;
  switch (milestone.kind) {
    case 'biggest_commit':
      return `${formatCompact(milestone.value)} lines changed`;
    case 'longest_gap':
      return formatDuration(milestone.value);
    case 'repo_age':
      return `${formatCompact(milestone.value)} days old`;
    case 'tag':
      return null;
    default:
      return `#${formatCompact(milestone.value)}`;
  }
};

interface HistoryTimelineProps {
  milestones: Milestone[];
}

export function HistoryTimeline({ milestones }: HistoryTimelineProps) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(milestones);
  if (milestones.length === 0) return <p className="py-4 text-center text-sm text-faint">No history yet.</p>;
  return (
    <div className="flex flex-col">
      <ol className="flex flex-col">
        {visible.map((milestone, index) => {
          const number = numberText(milestone);
          return (
            <li key={`${milestone.kind}-${milestone.label}-${milestone.ts}`} className="relative flex gap-3 pb-3 pl-5 last:pb-0">
              <span className="absolute left-0 top-1.5 size-2 rounded-full bg-primary" />
              {index < visible.length - 1 && <span className="absolute bottom-0 left-[3px] top-3.5 w-px bg-border" />}
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-baseline gap-2 text-sm">
                  <span className="min-w-0 truncate font-medium" title={milestone.label}>
                    {milestone.label}
                  </span>
                  {number && <span className="shrink-0 text-xs text-primary">{number}</span>}
                  <span className="ml-auto shrink-0 text-xs text-faint">{formatDay(milestone.ts)}</span>
                </div>
                {milestone.detail && <span className="truncate text-xs text-muted">{milestone.detail}</span>}
                {milestone.oid && <span className="font-mono text-xs text-faint">{milestone.oid.slice(0, 7)}</span>}
              </div>
            </li>
          );
        })}
      </ol>
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}
