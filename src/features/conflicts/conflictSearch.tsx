import { cn } from '@darkmagicstudios/design-system';
import type { SearchRange } from '@/features/diff/diffShared';
import { findTextMatches } from '@/shared/findText';

export type ConflictArea = 'current' | 'incoming' | 'both' | 'result';

export interface ConflictSearchRow {
  row: number;
  rowKey: string;
  texts: Array<{ area: ConflictArea; text: string; rangeKey: string }>;
}

export interface ConflictMatch {
  area: ConflictArea;
  row: number;
  rowKey: string;
  rangeKey: string;
  start: number;
  end: number;
}

export function findConflictMatches(
  rows: ConflictSearchRow[],
  query: string,
  caseSensitive: boolean,
): ConflictMatch[] {
  if (!query) return [];
  const matches: ConflictMatch[] = [];
  for (const row of rows) {
    for (const text of row.texts) {
      for (const match of findTextMatches(text.text, query, caseSensitive)) {
        matches.push({
          area: text.area,
          row: row.row,
          rowKey: row.rowKey,
          rangeKey: text.rangeKey,
          ...match,
        });
      }
    }
  }
  return matches;
}

export function buildSearchRanges(
  matches: ConflictMatch[],
  current: number,
): Map<string, SearchRange[]> {
  const ranges = new Map<string, SearchRange[]>();
  matches.forEach((match, index) => {
    const list = ranges.get(match.rangeKey) ?? [];
    list.push({ start: match.start, end: match.end, current: index === current });
    ranges.set(match.rangeKey, list);
  });
  return ranges;
}

export function HighlightedText({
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
        className={cn(
          'rounded-sm',
          range.current ? 'bg-primary/60 ring-1 ring-primary' : 'bg-primary/30',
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
