import { useEffect, useMemo } from 'react';
import { FindBar } from '@/components/FindBar';
import { findLineTextMatches, useInFileFindBase } from '@/shared/inFileFind';
import { HighlightedPlainText, lineHighlightRanges } from '@/shared/searchHighlight';
import { registerEditorFind } from '@/features/find/findEscape';
import type { SearchRange } from '@/features/diff/diffShared';

const LINE_HEIGHT_PX = 20;
const PADDING_Y_PX = 12;

export function useEditorFind(
  content: string | null,
  scrollRef: React.RefObject<HTMLTextAreaElement | null>,
  enabled = true,
) {
  const lines = useMemo(() => (content === null ? [] : content.split('\n')), [content]);
  const find = useInFileFindBase(content);
  const matches = useMemo(
    () =>
      content !== null && find.open && find.query
        ? findLineTextMatches(lines, find.query, find.caseSensitive)
        : [],
    [content, find.open, find.query, find.caseSensitive, lines],
  );
  const { bounded, next, prev } = find.bindMatches(matches.length);
  const lineRanges = useMemo(
    () => (find.open && find.query && matches.length > 0 ? lineHighlightRanges(matches, bounded) : new Map<number, SearchRange[]>()),
    [find.open, find.query, matches, bounded],
  );

  useEffect(() => {
    registerEditorFind({
      isOpen: () => find.open,
      close: find.closeFind,
    });
    return () => registerEditorFind(null);
  }, [find.open, find.closeFind]);

  useEffect(() => {
    if (!find.open || matches.length === 0) return;
    const el = scrollRef.current;
    if (!el) return;
    const match = matches[bounded];
    const top = match.lineIndex * LINE_HEIGHT_PX + PADDING_Y_PX - el.clientHeight * 0.35;
    el.scrollTo({ top: Math.max(0, top) });
    requestAnimationFrame(() => {
      el
        .closest('[data-editor-pane]')
        ?.querySelector('[data-search-mark="current"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }, [find.open, matches, bounded, scrollRef]);

  const openFind = () => {
    if (content === null || !enabled) return;
    find.openFind();
  };

  useEffect(() => {
    if (!enabled && find.open) find.closeFind();
  }, [enabled, find.open, find.closeFind]);

  const highlightLayer =
    find.open && find.query && content !== null ? (
      <pre
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 m-0 overflow-hidden p-3 select-none text-transparent"
        style={{
          fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)',
          fontSize: '12px',
          lineHeight: `${LINE_HEIGHT_PX}px`,
          letterSpacing: '0px',
          tabSize: 2,
          whiteSpace: 'pre',
          boxSizing: 'border-box',
        }}
      >
        {lines.map((line, lineIndex) => (
          <div key={lineIndex}>
            <HighlightedPlainText text={line || ' '} ranges={lineRanges.get(lineIndex)} />
          </div>
        ))}
        {content.endsWith('\n') ? '\n\u200B' : ''}
      </pre>
    ) : null;

  const findBar = find.open ? (
    <FindBar
      className="right-4 top-2 z-30"
      inputRef={find.inputRef}
      query={find.query}
      onQueryChange={find.setQuery}
      caseSensitive={find.caseSensitive}
      onToggleCase={() => find.setCaseSensitive((value) => !value)}
      current={bounded}
      total={matches.length}
      onPrev={prev}
      onNext={next}
      onClose={find.closeFind}
      placeholder="Find in file…"
    />
  ) : null;

  return { findBar, highlightLayer, openFind, findOpen: find.open, closeFind: find.closeFind };
}