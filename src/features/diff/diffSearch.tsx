import { useEffect, useMemo, useRef, useState } from 'react';
import type { DiffLine, FileDiff } from '@darkmagicstudios/core';
import { FindBar } from '@/components/FindBar';
import { findTextMatches } from '@/shared/findText';
import { useUi } from '@/features/ui/store';
import type { SearchRange, SearchRanges } from './diffShared';
import { flattenDiff, HEADER_H, LINE_H } from './VirtualDiff';
import { panControllers } from './pan';

interface DiffMatch {
  line: DiffLine;
  start: number;
  end: number;
}

function findMatches(diff: FileDiff, query: string, caseSensitive: boolean): DiffMatch[] {
  if (!query) return [];
  const matches: DiffMatch[] = [];
  for (const hunk of diff.hunks) {
    for (const line of hunk.lines) {
      for (const match of findTextMatches(line.content, query, caseSensitive)) {
        matches.push({ line, ...match });
      }
    }
  }
  return matches;
}

export function useDiffFind(diff: FileDiff | null, scrollRef: React.RefObject<HTMLDivElement>) {
  const diffView = useUi((s) => s.diffView);
  const wrapLines = useUi((s) => s.wrapLines);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const matches = useMemo(
    () => (diff && open ? findMatches(diff, query, caseSensitive) : []),
    [diff, open, query, caseSensitive],
  );
  const bounded = matches.length > 0 ? current % matches.length : 0;

  useEffect(() => {
    setCurrent(0);
  }, [query, caseSensitive, diff]);

  const search = useMemo<SearchRanges | undefined>(() => {
    if (!open || matches.length === 0) return undefined;
    const map: SearchRanges = new Map();
    matches.forEach((m, i) => {
      const ranges = map.get(m.line) ?? [];
      ranges.push({ start: m.start, end: m.end, current: i === bounded });
      map.set(m.line, ranges);
    });
    return map;
  }, [open, matches, bounded]);

  useEffect(() => {
    if (!open || matches.length === 0 || !diff) return;
    const el = scrollRef.current;
    if (!el) return;
    if (wrapLines) {
      requestAnimationFrame(() => {
        el.querySelector('[data-search-mark="current"]')?.scrollIntoView({ block: 'center' });
      });
      return;
    }
    const target = matches[bounded];
    const rows = flattenDiff(diff, diffView === 'split');
    let offset = 0;
    for (const row of rows) {
      const hit =
        row.kind === 'line'
          ? row.line === target.line
          : row.kind === 'pair' && (row.left === target.line || row.right === target.line);
      if (hit) break;
      offset += row.kind === 'header' ? HEADER_H : LINE_H;
    }
    el.scrollTo({ top: Math.max(0, offset - el.clientHeight * 0.35) });
    const revealHorizontally = () => {
      const mark = el.querySelector('[data-search-mark="current"]');
      const pane = mark?.closest('[data-diff-pane]');
      if (!mark || !pane) return;
      const panBy = panControllers.get(pane as HTMLElement);
      if (!panBy) return;
      const paneRect = pane.getBoundingClientRect();
      const markRect = mark.getBoundingClientRect();
      if (markRect.left < paneRect.left + 24 || markRect.right > paneRect.right - 24) {
        panBy(markRect.left - paneRect.left - paneRect.width * 0.3);
      }
    };
    requestAnimationFrame(() => requestAnimationFrame(revealHorizontally));
  }, [open, matches, bounded, diff, diffView, wrapLines, scrollRef]);

  const openFind = () => {
    if (!diff) return;
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.select());
  };

  useEffect(() => {
    if (!diff) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFind();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [diff]);

  const next = () => matches.length > 0 && setCurrent((c) => (c + 1) % matches.length);
  const prev = () => matches.length > 0 && setCurrent((c) => (c - 1 + matches.length) % matches.length);
  const close = () => setOpen(false);

  const findBar = open ? (
    <FindBar
      className="right-6 top-2"
      inputRef={inputRef}
      query={query}
      onQueryChange={setQuery}
      caseSensitive={caseSensitive}
      onToggleCase={() => setCaseSensitive((v) => !v)}
      current={bounded}
      total={matches.length}
      onPrev={prev}
      onNext={next}
      onClose={close}
      placeholder="Find in diff…"
    />
  ) : null;

  return { findBar, search, openFind, findOpen: open };
}

export type { SearchRange, SearchRanges };
