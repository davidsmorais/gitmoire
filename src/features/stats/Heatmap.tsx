import { useMemo } from 'react';
import { buildHeatmap, heatmapLevel, type DayCount } from '@darkmagicstudios/core';
import { cn } from '@darkmagicstudios/design-system';

const LEVEL_CLASS = ['bg-surface-raised', 'bg-primary/25', 'bg-primary/50', 'bg-primary/75', 'bg-primary'] as const;
const WEEKS = 53;

interface HeatmapProps {
  days: DayCount[];
}

export function Heatmap({ days }: HeatmapProps) {
  const { cells, max } = useMemo(() => buildHeatmap(days, WEEKS), [days]);
  if (cells.length === 0) return <p className="py-6 text-center text-sm text-faint">No commits in this range.</p>;
  return (
    <div className="overflow-x-auto">
      <div
        className="grid w-max grid-flow-col gap-[3px]"
        style={{ gridTemplateRows: 'repeat(7, 12px)', gridAutoColumns: '12px' }}
        role="img"
        aria-label="Commit activity calendar"
      >
        {cells.map((cell) => (
          <div
            key={cell.day}
            title={`${cell.day}: ${cell.count} ${cell.count === 1 ? 'commit' : 'commits'}`}
            className={cn('size-3 rounded-[2px]', LEVEL_CLASS[heatmapLevel(cell.count, max)])}
          />
        ))}
      </div>
    </div>
  );
}
