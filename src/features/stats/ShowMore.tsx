import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@darkmagicstudios/design-system';

export const SECTION_LIMIT = 10;

export function useSectionLimit<T>(items: T[], limit = SECTION_LIMIT) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, limit);
  return {
    visible,
    expanded,
    totalCount: items.length,
    hasMore: items.length > limit,
    toggle: () => setExpanded((value) => !value),
  };
}

interface ShowMoreProps {
  totalCount: number;
  expanded: boolean;
  onToggle: () => void;
}

export function ShowMore({ totalCount, expanded, onToggle }: ShowMoreProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className="mt-1 flex items-center gap-1 self-start rounded-md px-1.5 py-1 text-xs text-muted transition-colors hover:bg-surface-raised hover:text-foreground"
    >
      <ChevronDown className={cn('size-3 transition-transform duration-200', !expanded && '-rotate-90')} />
      {expanded ? 'Show less' : `Show all ${totalCount}`}
    </button>
  );
}
