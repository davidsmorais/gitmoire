import { formatDuration, type AgentGroup } from '@darkmagicstudios/core';
import { ShowMore, useSectionLimit } from './ShowMore';

interface AgentGroupListProps {
  groups: AgentGroup[];
  label?: (key: string) => string;
}

export function AgentGroupList({ groups, label }: AgentGroupListProps) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(groups);
  if (groups.length === 0) return <p className="py-2 text-center text-sm text-faint">Nothing yet.</p>;
  const max = Math.max(1, ...groups.map((g) => g.runs));
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col gap-1.5">
        {visible.map((group) => (
          <li key={group.key} className="flex items-center gap-2 text-xs">
            <span className="w-32 shrink-0 truncate" title={group.key}>
              {label ? label(group.key) : group.key}
            </span>
            <div className="flex h-2 flex-1 overflow-hidden rounded-full bg-surface-raised">
              <div className="h-2 bg-success/70" style={{ width: `${(group.finished / max) * 100}%` }} />
              <div className="h-2 bg-danger/70" style={{ width: `${(group.failed / max) * 100}%` }} />
              <div className="h-2 bg-warning/70" style={{ width: `${(group.cancelled / max) * 100}%` }} />
            </div>
            <span className="w-40 shrink-0 text-right tabular-nums text-muted">
              {group.runs} {group.runs === 1 ? 'run' : 'runs'} · {formatDuration(group.totalSecs)}
            </span>
          </li>
        ))}
      </ul>
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}
