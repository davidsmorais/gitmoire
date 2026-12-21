import { cn } from '@darkmagicstudios/design-system';
import type { SearchRange } from '@/features/diff/diffShared';

export function HighlightedPlainText({
  text,
  ranges,
}: {
  text: string;
  ranges?: SearchRange[];
}) {
  if (!ranges || ranges.length === 0) return <>{text || ' '}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach((range, index) => {
    if (range.start > at) parts.push(text.slice(at, range.start));
    parts.push(
      <span
        key={index}
        data-search-hit={range.current ? 'current' : undefined}
        data-search-mark={range.current ? 'current' : 'match'}
        className={cn(
          'rounded-sm',
          range.current ? 'bg-primary/50 ring-1 ring-primary' : 'bg-primary/25',
        )}
      >
        {text.slice(range.start, range.end)}
      </span>,
    );
    at = range.end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}

export function lineHighlightRanges(
  matches: Array<{ lineIndex: number; start: number; end: number }>,
  bounded: number,
): Map<number, SearchRange[]> {
  const map = new Map<number, SearchRange[]>();
  matches.forEach((match, index) => {
    const list = map.get(match.lineIndex) ?? [];
    list.push({ start: match.start, end: match.end, current: index === bounded });
    map.set(match.lineIndex, list);
  });
  return map;
}