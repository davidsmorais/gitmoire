import { formatBytes, formatCompact, type Makeup } from '@darkmagicstudios/core';
import { ShowMore, useSectionLimit } from './ShowMore';
import { StatTile } from './StatTile';

interface MakeupPanelProps {
  makeup: Makeup;
}

export function MakeupPanel({ makeup }: MakeupPanelProps) {
  const { visible, expanded, totalCount, hasMore, toggle } = useSectionLimit(makeup.languages);
  const max = Math.max(1, ...makeup.languages.map((language) => language.loc));
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <StatTile label="Lines of code" value={formatCompact(makeup.loc)} />
        <StatTile label="Files" value={formatCompact(makeup.files)} />
        <StatTile label="Size" value={formatBytes(makeup.sizeBytes)} />
        <StatTile label="Branches" value={String(makeup.branches)} />
        <StatTile label="Tags" value={String(makeup.tags)} />
      </div>
      {makeup.languages.length === 0 ? (
        <p className="py-2 text-center text-sm text-faint">No recognised source files.</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {visible.map((language) => (
            <li key={language.name} className="flex items-center gap-2 text-xs">
              <span className="w-24 shrink-0 truncate">{language.name}</span>
              <div className="h-2 flex-1 rounded-full bg-surface-raised">
                <div className="h-2 rounded-full bg-primary/70" style={{ width: `${(language.loc / max) * 100}%` }} />
              </div>
              <span className="w-36 shrink-0 text-right tabular-nums text-muted">
                {formatCompact(language.loc)} lines · {language.files} files
              </span>
            </li>
          ))}
        </ul>
      )}
      {hasMore && <ShowMore totalCount={totalCount} expanded={expanded} onToggle={toggle} />}
    </div>
  );
}
