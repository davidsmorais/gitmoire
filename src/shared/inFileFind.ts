import { useCallback, useEffect, useRef, useState } from 'react';
import { findTextMatches } from '@/shared/findText';

export interface LineTextMatch {
  lineIndex: number;
  start: number;
  end: number;
}

export function findLineTextMatches(
  lines: string[],
  query: string,
  caseSensitive: boolean,
): LineTextMatch[] {
  if (!query) return [];
  const matches: LineTextMatch[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    for (const match of findTextMatches(lines[lineIndex], query, caseSensitive)) {
      matches.push({ lineIndex, ...match });
    }
  }
  return matches;
}

export function boundedMatchIndex(current: number, total: number): number {
  return total > 0 ? ((current % total) + total) % total : 0;
}

export function findMatchCounter(query: string, current: number, total: number): string {
  if (!query) return '';
  if (total === 0) return '0 / 0';
  return `${current + 1} / ${total}`;
}

export function nextMatchIndex(current: number, total: number): number {
  return total > 0 ? (current + 1) % total : 0;
}

export function prevMatchIndex(current: number, total: number): number {
  return total > 0 ? (current - 1 + total) % total : 0;
}

export function useInFileFindBase(resetKey: unknown) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setCurrent(0);
  }, [query, caseSensitive, resetKey]);

  const openFind = useCallback(() => {
    setOpen(true);
    requestAnimationFrame(() => inputRef.current?.select());
  }, []);

  const closeFind = useCallback(() => {
    setOpen(false);
    setQuery('');
    setCaseSensitive(false);
    setCurrent(0);
  }, []);

  const bindMatches = (total: number) => {
    const bounded = boundedMatchIndex(current, total);
    const next = () => total > 0 && setCurrent((value) => nextMatchIndex(value, total));
    const prev = () => total > 0 && setCurrent((value) => prevMatchIndex(value, total));
    return { bounded, next, prev };
  };

  return {
    open,
    query,
    caseSensitive,
    current,
    inputRef,
    setQuery,
    setCaseSensitive,
    openFind,
    closeFind,
    bindMatches,
  };
}