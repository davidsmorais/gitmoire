import { formatCompact, type Hotspot } from '@darkmagicstudios/core';
import { ShowMore, useSectionLimit } from './ShowMore';

interface HotspotsTableProps {
  hotspots: Hotspot[];
  emptyText: string;
}

export function HotspotsTable({ hotspots, emptyText }: HotspotsTableProps) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(hotspots);
  if (hotspots.length === 0) return <p className="py-4 text-center text-sm text-faint">{emptyText}</p>;
  const maxChurn = Math.max(1, ...hotspots.map((h) => h.churn));
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col">
        {visible.map((hotspot) => {
          const slash = hotspot.path.lastIndexOf('/');
          const name = hotspot.path.slice(slash + 1);
          const dir = slash >= 0 ? hotspot.path.slice(0, slash + 1) : '';
          return (
            <li key={hotspot.path} className="flex flex-col gap-1 border-t border-border-subtle py-1.5 text-xs first:border-t-0">
              <div className="flex items-center gap-2">
                <span className="flex min-w-0 flex-1 items-baseline" title={hotspot.path}>
                  <span className="max-w-full shrink-0 truncate font-mono">{name}</span>
                  <span className="min-w-0 flex-1 truncate pl-2 font-mono text-faint">{dir}</span>
                </span>
                <span className="shrink-0 tabular-nums text-muted">{hotspot.commits} commits</span>
                <span className="w-40 shrink-0 text-right tabular-nums text-muted">
                  {formatCompact(hotspot.churn)} lines · {hotspot.authors} {hotspot.authors === 1 ? 'author' : 'authors'}
                </span>
              </div>
              <div className="h-1 rounded-full bg-surface-raised">
                <div className="h-1 rounded-full bg-primary/70" style={{ width: `${(hotspot.churn / maxChurn) * 100}%` }} />
              </div>
            </li>
          );
        })}
      </ul>
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}
