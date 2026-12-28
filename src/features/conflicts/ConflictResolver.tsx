import { failToast } from '@/shared/copy';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { basename, dirname, modKey } from '@/shared/utils';
import { useVirtualizer } from '@tanstack/react-virtual';
import { toast } from 'sonner';
import { motion } from 'framer-motion';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  GitMerge,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  WandSparkles,
  X,
} from 'lucide-react';
import {
  aiCapabilities,
  isAiAbortError,
  parseConflicts,
  serializeResolution,
  type Block,
  type ConflictBlock,
  type RepoState,
} from '@darkmagicstudios/core';
import { Badge, Button, Checkbox, Hint, Kbd, Logo, Spinner, cn } from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { continueSequencerAfterConflicts } from '@/features/conflicts/continueSequencer';
import { toastOutcome } from '@/shared/toastOutcome';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { aiConfigured, getAiProvider } from '@/features/ai/client';
import { AiText } from '@/features/ai/AiText';
import { RunesLoader } from '@/components/RunesLoader';
import { confirmDialog } from '@/components/confirm';
import { FindBar } from '@/components/FindBar';
import type { SearchRange } from '@/features/diff/diffShared';
import { ImageConflictResolver, type ImageConflictData } from '@/features/conflicts/ImageConflictResolver';
import {
  buildSearchRanges,
  findConflictMatches,
  HighlightedText,
  type ConflictArea,
  type ConflictMatch,
  type ConflictSearchRow,
} from '@/features/conflicts/conflictSearch';

type Side = 'current' | 'incoming';

interface Pick {
  side: Side;
  line: number;
}

const EMPTY_SIDE = -1;
const VIRTUAL_THRESHOLD = 1500;
const TEXT_ROW_HEIGHT = 20;
const CONFLICT_ROW_HEIGHT = 24;

type PaneRow =
  | { kind: 'text'; block: number; text: string; li: number }
  | { kind: 'header'; block: number }
  | { kind: 'conflict'; block: number; li: number; last: boolean };

interface SideStart {
  a: number;
  b: number;
}

type OutputRow =
  | { kind: 'text'; text: string; key: string; lineNo: number }
  | { kind: 'unresolved'; block: number; text: string; first: boolean; key: string; lineNo: number }
  | { kind: 'suggested'; block: number; text: string; first: boolean; key: string; lineNo: number }
  | { kind: 'suggest-note'; block: number; key: string }
  | { kind: 'pick'; side: Side; text: string; block: number; first: boolean; key: string; lineNo: number }
  | { kind: 'edited'; text: string; block: number; first: boolean; key: string; lineNo: number }
  | { kind: 'deleted'; block: number; side: Side | null; key: string }
  | { kind: 'editor'; block: number; key: string };

type BlockState = 'unresolved' | 'resolved' | 'edited';

const MARKER_LINE = /^<{7}(?: |\r?$)/m;

let suggestDisclosureShown = false;

interface Suggestion {
  lines: string[];
  rationale: string;
  confidence: aiCapabilities.ConflictConfidence;
}

const CONFIDENCE_TONE = { high: 'success', medium: 'primary', low: 'neutral' } as const;

const FIND_AREA_LABEL: Record<ConflictArea, string> = {
  current: 'A',
  incoming: 'B',
  both: 'A/B',
  result: 'Result',
};

function unresolvedPreview(block: ConflictBlock): string[] {
  if (block.base && block.base.length > 0) return block.base;
  if (block.current.length > 0) return block.current;
  return [''];
}

function stripCr(line: string): string {
  return line.replace(/\r$/, '');
}

function blockUsesCrlf(block: ConflictBlock): boolean {
  return block.markers.open.endsWith('\r');
}

function editSaveLines(edit: string, crlf: boolean): string[] {
  if (edit === '') return [];
  const lines = edit.split('\n').map(stripCr);
  return crlf ? lines.map((line) => `${line}\r`) : lines;
}

function normalizePicks(picks: Pick[]): Pick[] {
  return [...picks].sort((x, y) => (x.side === y.side ? x.line - y.line : x.side === 'current' ? -1 : 1));
}

function buildPaneRows(blocks: Block[] | null): {
  rows: PaneRow[];
  blockStart: Map<number, number>;
  lineStart: Map<number, SideStart>;
  lastLine: number;
} {
  const rows: PaneRow[] = [];
  const blockStart = new Map<number, number>();
  const lineStart = new Map<number, SideStart>();
  let a = 1;
  let b = 1;
  (blocks ?? []).forEach((blk, block) => {
    blockStart.set(block, rows.length);
    lineStart.set(block, { a, b });
    if (blk.kind === 'text') {
      blk.lines.forEach((text, li) => rows.push({ kind: 'text', block, text, li }));
      a += blk.lines.length;
      b += blk.lines.length;
      return;
    }
    rows.push({ kind: 'header', block });
    const count = Math.max(blk.current.length || 1, blk.incoming.length || 1);
    for (let li = 0; li < count; li += 1) {
      rows.push({ kind: 'conflict', block, li, last: li === count - 1 });
    }
    a += blk.current.length;
    b += blk.incoming.length;
  });
  return { rows, blockStart, lineStart, lastLine: Math.max(a, b) };
}

function gutterWidth(lastLine: number): number {
  return Math.max(36, String(lastLine).length * 7 + 14);
}

function LineNo({ n }: { n: number | null }) {
  return (
    <span
      data-line-no
      style={{ width: 'var(--gutter)' }}
      className="shrink-0 select-none pr-2 text-right font-mono text-[10px] leading-5 text-faint tabular-nums"
    >
      {n ?? ''}
    </span>
  );
}

function useOffsetTop(ref: React.RefObject<HTMLDivElement>): number {
  const [offset, setOffset] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) setOffset((prev) => (prev === el.offsetTop ? prev : el.offsetTop));
  });
  return offset;
}

function sideLabel(block: ConflictBlock, side: Side, headBranch: string | null): string {
  const raw = side === 'current' ? block.currentLabel : block.incomingLabel;
  if (side === 'current' && (raw === 'HEAD' || raw === '') && headBranch) return headBranch;
  return raw || (side === 'current' ? 'current' : 'incoming');
}

function sideHint(state: RepoState | undefined, side: Side): string {
  switch (state) {
    case 'rebase':
      return side === 'current'
        ? 'The branch you are rebasing onto. Git calls this side HEAD while a rebase runs.'
        : 'Your commit, being replayed on top of it.';
    case 'cherrypick':
      return side === 'current' ? 'Your branch as it is now.' : 'The commit being cherry-picked.';
    case 'revert':
      return side === 'current' ? 'Your branch as it is now.' : 'What the revert wants to undo.';
    default:
      return side === 'current' ? 'The branch you are on (HEAD).' : 'The branch being merged in.';
  }
}

function finishHint(state: RepoState | undefined): string {
  switch (state) {
    case 'cherrypick':
      return 'Commit to finish the cherry-pick.';
    case 'revert':
      return 'Commit to finish the revert.';
    default:
      return 'Commit to finish the merge.';
  }
}

export function ConflictResolver({ file, onResolved }: { file: string; onResolved: () => Promise<void> }) {
  const repo = useRepo((s) => s.repo);
  const conflicts = useRepo((s) => s.conflicts);
  const openConflict = useUi((s) => s.openConflict);
  const overlayRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlayRef.current?.focus({ preventScroll: true });
  }, []);
  const [imageConflict, setImageConflict] = useState<ImageConflictData | null>(null);
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [picks, setPicks] = useState<Map<number, Pick[]>>(new Map());
  const [manualText, setManualText] = useState<string | null>(null);
  const [activeConflict, setActiveConflict] = useState(0);
  const [saving, setSaving] = useState(false);
  const [aiText, setAiText] = useState<string | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const aiRunRef = useRef(0);
  const aiControllerRef = useRef<AbortController | null>(null);
  useEffect(() => () => {
    aiControllerRef.current?.abort();
    aiControllerRef.current = null;
  }, [file]);
  const [suggestions, setSuggestions] = useState<Map<number, Suggestion>>(new Map());
  const [suggestBusy, setSuggestBusy] = useState(false);
  const [suggestBlock, setSuggestBlock] = useState<number | null>(null);
  const [suggestProgress, setSuggestProgress] = useState<{ done: number; total: number } | null>(null);
  const suggestRunRef = useRef(0);
  const [blockEdits, setBlockEdits] = useState<Map<number, string>>(new Map());
  const [editingBlock, setEditingBlock] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [lastTouched, setLastTouched] = useState<number | null>(null);
  const editSessionRef = useRef<{
    block: number;
    before: string | undefined;
    focused: boolean;
    caretLine: number;
  } | null>(null);
  const blockRefs = useRef(new Map<number, HTMLDivElement>());
  const outputBlockRefs = useRef(new Map<number, HTMLDivElement>());
  const topScrollRef = useRef<HTMLDivElement>(null);
  const topListRef = useRef<HTMLDivElement>(null);
  const outputScrollRef = useRef<HTMLDivElement>(null);
  const outputListRef = useRef<HTMLDivElement>(null);
  const findInputRef = useRef<HTMLInputElement>(null);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findCase, setFindCase] = useState(false);
  const [findCurrent, setFindCurrent] = useState(0);
  const [baseText, setBaseText] = useState<string | null>(null);
  const [baseUnavailable, setBaseUnavailable] = useState(false);
  const [baseUnavailableReason, setBaseUnavailableReason] = useState<string | null>(null);
  const [showBase, setShowBase] = useState(false);

  const path = repo?.path ?? '';
  const repoState = repo?.state;

  useEffect(() => {
    let cancelled = false;
    void ipc
      .conflictRead(path, file)
      .then((cf) => {
        if (cancelled) return;
        setFindOpen(false);
        setFindQuery('');
        setFindCurrent(0);
        if (cf.isImage) {
          setImageConflict({
            currentImage: cf.currentImage ?? null,
            incomingImage: cf.incomingImage ?? null,
            baseImage: cf.baseImage ?? null,
          });
          setBlocks(null);
          return;
        }
        setImageConflict(null);
        setBaseText(cf.baseContent ?? null);
        setBaseUnavailable(cf.baseUnavailable ?? false);
        setBaseUnavailableReason(cf.baseUnavailableReason ?? null);
        setShowBase(Boolean(cf.baseContent) || cf.baseContent === '');
        setBlocks(parseConflicts(cf.content));
        setPicks(new Map());
        setManualText(null);
        setBlockEdits(new Map());
        setSuggestions(new Map());
        suggestRunRef.current += 1;
        setSuggestBusy(false);
        setSuggestBlock(null);
        setSuggestProgress(null);
        editSessionRef.current = null;
        setEditingBlock(null);
      })
      .catch((error) => {
        toast.error(`Could not read ${file}: ${(error as { message?: string }).message ?? error}`);
        openConflict(null);
      });
    return () => {
      cancelled = true;
    };
  }, [path, file, openConflict]);

  const conflictIndices = useMemo(
    () => (blocks ? blocks.flatMap((b, i) => (b.kind === 'conflict' ? [i] : [])) : []),
    [blocks],
  );
  const paneModel = useMemo(() => buildPaneRows(blocks), [blocks]);
  const virtualized = paneModel.rows.length > VIRTUAL_THRESHOLD;
  const outputStarts = useMemo(() => {
    const starts = new Map<number, number>();
    let n = 1;
    (blocks ?? []).forEach((block, index) => {
      starts.set(index, n);
      if (block.kind === 'text') {
        n += block.lines.length;
        return;
      }
      if (editingBlock === index) {
        n += Math.max(1, editDraft === '' ? 0 : editDraft.split('\n').length);
        return;
      }
      const edit = blockEdits.get(index);
      if (edit !== undefined) {
        n += edit === '' ? 0 : edit.split('\n').length;
        return;
      }
      const blockPicks = picks.get(index) ?? [];
      if (blockPicks.length === 0) {
        n += (suggestions.get(index)?.lines ?? unresolvedPreview(block)).length;
        return;
      }
      n += blockPicks.filter((p) => p.line !== EMPTY_SIDE).length;
    });
    return starts;
  }, [blocks, picks, blockEdits, editingBlock, editDraft, suggestions]);

  const outputModel = useMemo<{ rows: OutputRow[]; blockRow: Map<number, number> }>(() => {
    const rows: OutputRow[] = [];
    const blockRow = new Map<number, number>();
    if (!blocks) return { rows, blockRow };
    blocks.forEach((block, index) => {
      const start = outputStarts.get(index) ?? 1;
      if (block.kind === 'text') {
        block.lines.forEach((text, li) => rows.push({ kind: 'text', text, key: `t${index}:${li}`, lineNo: start + li }));
        return;
      }
      blockRow.set(index, rows.length);
      if (editingBlock === index) {
        rows.push({ kind: 'editor', block: index, key: `ed${index}` });
        return;
      }
      const edit = blockEdits.get(index);
      if (edit !== undefined) {
        if (edit === '') {
          rows.push({ kind: 'deleted', block: index, side: null, key: `d${index}` });
          return;
        }
        edit
          .split('\n')
          .forEach((text, li) =>
            rows.push({ kind: 'edited', text, block: index, first: li === 0, key: `e${index}:${li}`, lineNo: start + li }),
          );
        return;
      }
      const blockPicks = picks.get(index) ?? [];
      if (blockPicks.length === 0) {
        const suggestion = suggestions.get(index);
        if (suggestion) {
          suggestion.lines.forEach((text, li) =>
            rows.push({ kind: 'suggested', text, block: index, first: li === 0, key: `s${index}:${li}`, lineNo: start + li }),
          );
          rows.push({ kind: 'suggest-note', block: index, key: `sn${index}` });
          return;
        }
        unresolvedPreview(block).forEach((text, li) =>
          rows.push({ kind: 'unresolved', block: index, text, first: li === 0, key: `u${index}:${li}`, lineNo: start + li }),
        );
        return;
      }
      const kept = blockPicks.filter((p) => p.line !== EMPTY_SIDE);
      if (kept.length === 0) {
        rows.push({ kind: 'deleted', block: index, side: blockPicks[0]?.side ?? null, key: `d${index}` });
        return;
      }
      kept.forEach((p, pi) =>
        rows.push({
          kind: 'pick',
          side: p.side,
          text: (p.side === 'current' ? block.current : block.incoming)[p.line],
          block: index,
          first: pi === 0,
          key: `p${index}:${pi}`,
          lineNo: start + pi,
        }),
      );
    });
    return { rows, blockRow };
  }, [blocks, picks, blockEdits, editingBlock, outputStarts, suggestions]);

  const searchRows = useMemo<ConflictSearchRow[]>(() => {
    const rows: ConflictSearchRow[] = [];
    paneModel.rows.forEach((row, index) => {
      if (row.kind === 'text') {
        const key = `t${row.block}:${row.li}`;
        rows.push({
          row: index,
          rowKey: key,
          texts: [{ area: 'both', text: row.text, rangeKey: key }],
        });
        return;
      }
      if (row.kind !== 'conflict' || !blocks) return;
      const block = blocks[row.block];
      if (block.kind !== 'conflict') return;
      const texts: ConflictSearchRow['texts'] = [];
      if (row.li < block.current.length) {
        texts.push({
          area: 'current',
          text: block.current[row.li],
          rangeKey: `c${row.block}:${row.li}`,
        });
      }
      if (row.li < block.incoming.length) {
        texts.push({
          area: 'incoming',
          text: block.incoming[row.li],
          rangeKey: `i${row.block}:${row.li}`,
        });
      }
      rows.push({ row: index, rowKey: `c${row.block}:${row.li}`, texts });
    });
    if (manualText === null) {
      outputModel.rows.forEach((row, index) => {
        if (
          row.kind !== 'text' &&
          row.kind !== 'unresolved' &&
          row.kind !== 'suggested' &&
          row.kind !== 'pick' &&
          row.kind !== 'edited'
        ) {
          return;
        }
        rows.push({
          row: index,
          rowKey: row.key,
          texts: [{ area: 'result', text: row.text, rangeKey: `result:${row.key}` }],
        });
      });
    }
    return rows;
  }, [paneModel, blocks, outputModel, manualText]);

  const findMatches = useMemo(
    () => (findOpen ? findConflictMatches(searchRows, findQuery, findCase) : []),
    [findOpen, searchRows, findQuery, findCase],
  );
  const findIndex = findMatches.length > 0 ? findCurrent % findMatches.length : 0;
  const findRanges = useMemo(
    () => buildSearchRanges(findMatches, findIndex),
    [findMatches, findIndex],
  );
  const activeMatch = findMatches[findIndex];
  const activeMatchKey = activeMatch
    ? `${activeMatch.area}:${activeMatch.rowKey}:${activeMatch.start}:${activeMatch.end}`
    : '';

  useEffect(() => {
    setFindCurrent(0);
  }, [findQuery, findCase]);

  useEffect(() => {
    if (imageConflict) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        event.stopPropagation();
        setFindOpen(true);
        requestAnimationFrame(() => findInputRef.current?.select());
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [imageConflict]);

  const topMargin = useOffsetTop(topListRef);
  const outputMargin = useOffsetTop(outputListRef);

  const topVirtualizer = useVirtualizer({
    count: paneModel.rows.length,
    getScrollElement: () => topScrollRef.current,
    estimateSize: (index) =>
      paneModel.rows[index].kind === 'text' ? TEXT_ROW_HEIGHT : CONFLICT_ROW_HEIGHT,
    overscan: 20,
    scrollMargin: topMargin,
    enabled: virtualized,
  });

  const outputVirtualizer = useVirtualizer({
    count: outputModel.rows.length,
    getScrollElement: () => outputScrollRef.current,
    estimateSize: (index) => (outputModel.rows[index].kind === 'editor' ? 240 : TEXT_ROW_HEIGHT),
    getItemKey: (index) => outputModel.rows[index].key,
    overscan: 20,
    scrollMargin: outputMargin,
    enabled: virtualized,
  });
  const total = conflictIndices.length;
  const resolvedCount = useMemo(
    () => conflictIndices.filter((i) => (picks.get(i)?.length ?? 0) > 0 || blockEdits.has(i)).length,
    [conflictIndices, picks, blockEdits],
  );
  const hasProgress = manualText !== null || blockEdits.size > 0 || resolvedCount > 0;

  const firstConflict = blocks?.find((b): b is ConflictBlock => b.kind === 'conflict');
  const headBranch = repo?.headBranch ?? null;
  const aLabel = firstConflict ? sideLabel(firstConflict, 'current', headBranch) : 'current';
  const bLabel = firstConflict ? sideLabel(firstConflict, 'incoming', headBranch) : 'incoming';
  const fileIndex = conflicts.indexOf(file);

  const pickedLines = (block: ConflictBlock, blockPicks: Pick[]): string[] =>
    blockPicks
      .filter((p) => p.line !== EMPTY_SIDE)
      .map((p) => (p.side === 'current' ? block.current : block.incoming)[p.line]);

  const buildResult = (): string => {
    if (!blocks) return '';
    const manualEdits = new Map<number, string[]>();
    const resolved = blocks.map((b, i) => {
      if (b.kind !== 'conflict') return b;
      const edit = blockEdits.get(i);
      const blockPicks = picks.get(i) ?? [];
      if (edit === undefined && blockPicks.length === 0) return b;
      manualEdits.set(i, edit !== undefined ? editSaveLines(edit, blockUsesCrlf(b)) : pickedLines(b, blockPicks));
      return { ...b, resolution: 'manual' as const };
    });
    return serializeResolution(resolved, manualEdits);
  };

  const manualHasMarkers = manualText !== null && MARKER_LINE.test(manualText);
  const blockEditsHaveMarkers = useMemo(
    () => [...blockEdits.values()].some((t) => MARKER_LINE.test(t)),
    [blockEdits],
  );
  const canSave =
    manualText !== null
      ? !manualHasMarkers
      : blocks !== null && resolvedCount === total && !blockEditsHaveMarkers;

  const guardEdits = async (blockIndex?: number): Promise<boolean> => {
    const replaceManual = manualText !== null;
    const replaceBlocks = blockIndex === undefined ? blockEdits.size > 0 : blockEdits.has(blockIndex);
    if (!replaceManual && !replaceBlocks) return true;
    const ok = await confirmDialog({
      title: 'Replace hand edits?',
      description: replaceManual
        ? 'Your hand-written result (and any hand-edited conflicts) will be replaced by the resolution built from the checkboxes.'
        : blockIndex === undefined
          ? 'Hand-edited conflict results will be replaced by the lines you pick.'
          : "This conflict's hand-edited result will be replaced by the lines you pick.",
      confirmLabel: 'Replace',
      destructive: true,
    });
    if (!ok) return false;
    if (replaceManual) setManualText(null);
    if (replaceBlocks) {
      if (blockIndex === undefined) setBlockEdits(new Map());
      else
        setBlockEdits((prev) => {
          const next = new Map(prev);
          next.delete(blockIndex);
          return next;
        });
    }
    return true;
  };

  const confirmLeave = async (): Promise<boolean> => {
    if (!hasProgress) return true;
    return confirmDialog({
      title: 'Leave this file unresolved?',
      description: 'Nothing is written until you mark the file resolved. The lines you picked and edited here will be lost.',
      path: file,
      confirmLabel: 'Leave',
      destructive: true,
    });
  };

  const requestClose = async () => {
    if (await confirmLeave()) openConflict(null);
  };

  const switchFile = async (direction: 1 | -1) => {
    if (conflicts.length < 2 || fileIndex < 0) return;
    const next = conflicts[(fileIndex + direction + conflicts.length) % conflicts.length];
    if (await confirmLeave()) openConflict(next);
  };

  const isPicked = (index: number, side: Side, line: number) =>
    (picks.get(index) ?? []).some((p) => p.side === side && p.line === line);

  const touch = (index: number) => {
    const at = conflictIndices.indexOf(index);
    if (at >= 0) setActiveConflict(at);
    setLastTouched(index);
  };

  const toggleLine = async (index: number, side: Side, line: number) => {
    if (!(await guardEdits(index))) return;
    setPicks((prev) => {
      const next = new Map(prev);
      const blockPicks = [...(next.get(index) ?? [])];
      const at = blockPicks.findIndex((p) => p.side === side && p.line === line);
      if (at >= 0) blockPicks.splice(at, 1);
      else blockPicks.push({ side, line });
      next.set(index, normalizePicks(blockPicks));
      return next;
    });
    touch(index);
  };

  const sideFullyPicked = (index: number, side: Side): boolean => {
    if (!blocks) return false;
    const block = blocks[index] as ConflictBlock;
    const lines = side === 'current' ? block.current : block.incoming;
    const blockPicks = picks.get(index) ?? [];
    if (lines.length === 0) return blockPicks.some((p) => p.side === side && p.line === EMPTY_SIDE);
    return lines.every((_, li) => blockPicks.some((p) => p.side === side && p.line === li));
  };

  const sidePartlyPicked = (index: number, side: Side): boolean =>
    (picks.get(index) ?? []).some((p) => p.side === side);

  const allOfSidePicked = (side: Side): boolean =>
    total > 0 && conflictIndices.every((i) => sideFullyPicked(i, side));

  const blockState = (index: number): BlockState =>
    blockEdits.has(index) ? 'edited' : (picks.get(index)?.length ?? 0) > 0 ? 'resolved' : 'unresolved';

  const toggleBlockSide = async (index: number, side: Side) => {
    if (!blocks || !(await guardEdits(index))) return;
    const block = blocks[index] as ConflictBlock;
    const lines = side === 'current' ? block.current : block.incoming;
    const takeAll = !sideFullyPicked(index, side);
    setPicks((prev) => {
      const next = new Map(prev);
      const blockPicks = [...(next.get(index) ?? [])].filter((p) => p.side !== side);
      if (takeAll) {
        if (lines.length === 0) blockPicks.push({ side, line: EMPTY_SIDE });
        else lines.forEach((_, li) => blockPicks.push({ side, line: li }));
      }
      next.set(index, normalizePicks(blockPicks));
      return next;
    });
    touch(index);
  };

  const togglePaneSide = async (side: Side) => {
    if (!blocks || !(await guardEdits())) return;
    const takeAll = !allOfSidePicked(side);
    setPicks((prev) => {
      const next = new Map(prev);
      for (const i of conflictIndices) {
        const block = blocks[i] as ConflictBlock;
        const lines = side === 'current' ? block.current : block.incoming;
        let blockPicks = [...(next.get(i) ?? [])];
        blockPicks = blockPicks.filter((p) => p.side !== side);
        if (takeAll) {
          if (lines.length === 0) blockPicks.push({ side, line: EMPTY_SIDE });
          else lines.forEach((_, li) => blockPicks.push({ side, line: li }));
        }
        next.set(i, normalizePicks(blockPicks));
      }
      return next;
    });
  };

  const reset = async () => {
    if (!(await guardEdits())) return;
    setPicks(new Map());
    editSessionRef.current = null;
    setEditingBlock(null);
  };

  const discardManual = async () => {
    const ok = await confirmDialog({
      title: 'Discard the hand-written result?',
      description: 'The result goes back to the lines picked from A and B.',
      confirmLabel: 'Discard',
      destructive: true,
    });
    if (ok) setManualText(null);
  };

  const lineFromEvent = (e: React.MouseEvent): number => {
    const row = (e.target as HTMLElement).closest('[data-line]');
    const value = row?.getAttribute('data-line');
    return value ? Number(value) : 0;
  };

  const startEdit = (index: number, caretLine = 0) => {
    if (!blocks) return;
    const block = blocks[index] as ConflictBlock;
    const edit = blockEdits.get(index);
    const blockPicks = picks.get(index) ?? [];
    const initial =
      edit !== undefined
        ? edit
        : blockPicks.length > 0
          ? pickedLines(block, blockPicks).map(stripCr).join('\n')
          : [...block.current, ...block.incoming].map(stripCr).join('\n');
    editSessionRef.current = { block: index, before: edit, focused: false, caretLine };
    setEditDraft(initial);
    setEditingBlock(index);
    const at = conflictIndices.indexOf(index);
    if (at >= 0) setActiveConflict(at);
    scrollTopToBlock(index);
  };

  const closeEditor = (revert: boolean) => {
    const session = editSessionRef.current;
    if (!session) return;
    if (revert) {
      setBlockEdits((prev) => {
        const next = new Map(prev);
        if (session.before === undefined) next.delete(session.block);
        else next.set(session.block, session.before);
        return next;
      });
    }
    editSessionRef.current = null;
    setEditingBlock(null);
  };

  const revertEdit = async (index: number) => {
    const ok = await confirmDialog({
      title: 'Discard hand-edited result?',
      description: 'This conflict goes back to the lines picked from A and B, or to unresolved.',
      confirmLabel: 'Discard',
      destructive: true,
    });
    if (!ok) return;
    setBlockEdits((prev) => {
      const next = new Map(prev);
      next.delete(index);
      return next;
    });
  };

  const registerOutputBlock = (index: number) => (el: HTMLDivElement | null) => {
    if (el) outputBlockRefs.current.set(index, el);
    else outputBlockRefs.current.delete(index);
  };

  const registerBlock = (index: number) => (el: HTMLDivElement | null) => {
    if (el) blockRefs.current.set(index, el);
    else blockRefs.current.delete(index);
  };

  const scrollBehavior = () => (useSettings.getState().reduceMotion ? 'auto' : 'smooth') as ScrollBehavior;

  const scrollOutputToBlock = (block: number) => {
    if (manualText !== null) return;
    if (virtualized) {
      const row = outputModel.blockRow.get(block);
      if (row !== undefined) outputVirtualizer.scrollToIndex(row, { align: 'center' });
    } else {
      outputBlockRefs.current.get(block)?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    }
  };

  const scrollTopToBlock = (blockIndex: number) => {
    if (virtualized) {
      topVirtualizer.scrollToIndex(paneModel.blockStart.get(blockIndex) ?? 0, { align: 'center' });
    } else {
      blockRefs.current.get(blockIndex)?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    }
  };

  const scrollSearchMatch = (match: ConflictMatch) => {
    if (match.area === 'result') {
      if (manualText !== null) return;
      if (virtualized) {
        outputVirtualizer.scrollToIndex(match.row, { align: 'center' });
      } else {
        outputScrollRef.current
          ?.querySelector(`[data-cf-row="${match.rowKey}"]`)
          ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      }
      return;
    }
    if (virtualized) {
      topVirtualizer.scrollToIndex(match.row, { align: 'center' });
    } else {
      topScrollRef.current
        ?.querySelector(`[data-cf-row="${match.rowKey}"]`)
        ?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
    }
  };

  useEffect(() => {
    if (!findOpen || !activeMatchKey) return;
    const match = findMatches[findIndex];
    if (!match) return;
    const id = requestAnimationFrame(() => scrollSearchMatch(match));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findOpen, activeMatchKey]);

  useEffect(() => {
    if (lastTouched === null) return;
    scrollOutputToBlock(lastTouched);
    setLastTouched(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastTouched]);

  useEffect(() => {
    if (!blocks || conflictIndices.length === 0) return;
    const id = requestAnimationFrame(() => {
      scrollTopToBlock(conflictIndices[0]);
      scrollOutputToBlock(conflictIndices[0]);
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks]);

  const jump = (direction: 1 | -1) => {
    if (total === 0) return;
    const next = (activeConflict + direction + total) % total;
    setActiveConflict(next);
    const blockIndex = conflictIndices[next];
    scrollTopToBlock(blockIndex);
    scrollOutputToBlock(blockIndex);
  };

  const explain = async (current: string, incoming: string) => {
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    const run = ++aiRunRef.current;
    const controller = new AbortController();
    aiControllerRef.current?.abort();
    aiControllerRef.current = controller;
    const stillRunning = () => aiRunRef.current === run;
    setAiText('');
    setAiBusy(true);
    try {
      let streamed = '';
      const text = await aiCapabilities.explainConflict(
        getAiProvider(),
        file,
        current,
        incoming,
        {
          signal: controller.signal,
          onDelta: (delta) => {
            streamed += delta;
            if (stillRunning()) setAiText(streamed);
          },
        },
      );
      if (stillRunning()) setAiText(text);
    } catch (error) {
      if (stillRunning() && !isAiAbortError(error)) {
        failToast('AI request', error);
      }
    } finally {
      if (aiControllerRef.current === controller) aiControllerRef.current = null;
      if (stillRunning()) setAiBusy(false);
    }
  };

  const stopExplain = () => {
    aiRunRef.current += 1;
    aiControllerRef.current?.abort();
    aiControllerRef.current = null;
    setAiBusy(false);
  };

  const suggestSkip = useMemo(() => aiCapabilities.conflictSuggestSkip(file), [file]);

  const ensureSuggestDisclosure = async (): Promise<boolean> => {
    const provider = useSettings.getState().ai.provider;
    if (provider === 'cli' || provider === 'ollama' || provider === 'lmstudio') return true;
    if (suggestDisclosureShown) return true;
    const ok = await confirmDialog({
      title: 'Send this conflict to AI?',
      description:
        'Only the file name and this conflict hunk leave the machine. The suggestion is a preview: nothing is applied or staged until you accept it and mark the file resolved.',
      confirmLabel: 'Continue',
    });
    if (ok) suggestDisclosureShown = true;
    return ok;
  };

  const storeSuggestion = (index: number, resolved: string, rationale: string, confidence: aiCapabilities.ConflictConfidence) => {
    setSuggestions((prev) =>
      new Map(prev).set(index, { lines: resolved.split('\n'), rationale, confidence }),
    );
    touch(index);
  };

  const suggestOne = async (index: number): Promise<boolean> => {
    if (!blocks) return false;
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return false;
    }
    if (suggestSkip) {
      toast.info(suggestSkip);
      return false;
    }
    if (!(await ensureSuggestDisclosure())) return false;
    const run = ++suggestRunRef.current;
    const stillRunning = () => suggestRunRef.current === run;
    setSuggestBusy(true);
    setSuggestBlock(index);
    try {
      const block = blocks[index] as ConflictBlock;
      const suggestion = await aiCapabilities.resolveConflict(
        getAiProvider(),
        file,
        block.base?.join('\n') ?? null,
        block.current.join('\n'),
        block.incoming.join('\n'),
      );
      if (!stillRunning()) return false;
      storeSuggestion(index, suggestion.resolved, suggestion.rationale, suggestion.confidence);
      return true;
    } catch (error) {
      if (stillRunning()) failToast('AI suggestion', error);
      return false;
    } finally {
      if (stillRunning()) {
        setSuggestBusy(false);
        setSuggestBlock(null);
      }
    }
  };

  const suggestAll = async () => {
    if (!blocks) return;
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    if (suggestSkip) {
      toast.info(suggestSkip);
      return;
    }
    if (!(await ensureSuggestDisclosure())) return;
    const targets = conflictIndices.filter(
      (i) => (picks.get(i)?.length ?? 0) === 0 && !blockEdits.has(i) && !suggestions.has(i),
    );
    if (targets.length === 0) {
      toast.info('Every conflict already has a resolution or suggestion');
      return;
    }
    const run = ++suggestRunRef.current;
    const stillRunning = () => suggestRunRef.current === run;
    setSuggestBusy(true);
    setSuggestProgress({ done: 0, total: targets.length });
    let failed = 0;
    for (const [at, index] of targets.entries()) {
      if (!stillRunning()) break;
      setSuggestBlock(index);
      const block = blocks[index] as ConflictBlock;
      try {
        const suggestion = await aiCapabilities.resolveConflict(
          getAiProvider(),
          file,
          block.base?.join('\n') ?? null,
          block.current.join('\n'),
          block.incoming.join('\n'),
        );
        if (!stillRunning()) break;
        storeSuggestion(index, suggestion.resolved, suggestion.rationale, suggestion.confidence);
      } catch {
        if (stillRunning()) failed += 1;
      }
      if (stillRunning()) setSuggestProgress({ done: at + 1, total: targets.length });
    }
    if (stillRunning()) {
      setSuggestBusy(false);
      setSuggestBlock(null);
      setSuggestProgress(null);
      if (failed > 0) toast.error(`${failed} suggestion${failed === 1 ? '' : 's'} failed`);
    }
  };

  const stopSuggest = () => {
    suggestRunRef.current += 1;
    setSuggestBusy(false);
    setSuggestBlock(null);
    setSuggestProgress(null);
  };

  const acceptSuggestion = (index: number) => {
    const suggestion = suggestions.get(index);
    if (!suggestion) return;
    setBlockEdits((prev) => new Map(prev).set(index, suggestion.lines.join('\n')));
    setSuggestions((prev) => {
      const next = new Map(prev);
      next.delete(index);
      return next;
    });
    touch(index);
  };

  const editSuggestion = (index: number) => {
    const suggestion = suggestions.get(index);
    if (!blocks || !suggestion) return;
    const initial = suggestion.lines.join('\n');
    editSessionRef.current = { block: index, before: blockEdits.get(index), focused: false, caretLine: 0 };
    setEditDraft(initial);
    setBlockEdits((prev) => new Map(prev).set(index, initial));
    setSuggestions((prev) => {
      const next = new Map(prev);
      next.delete(index);
      return next;
    });
    setEditingBlock(index);
    const at = conflictIndices.indexOf(index);
    if (at >= 0) setActiveConflict(at);
    scrollTopToBlock(index);
  };

  const discardSuggestion = (index: number) => {
    setSuggestions((prev) => {
      const next = new Map(prev);
      next.delete(index);
      return next;
    });
  };

  const save = async () => {
    if (!canSave || saving) return;
    setSaving(true);
    try {
      const list = useRepo.getState().conflicts;
      const at = list.indexOf(file);
      const remaining = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].filter((f) => f !== file);
      await ipc.conflictResolve(path, file, manualText ?? buildResult());
      if (remaining.length > 0) {
        toast.success(`${basename(file)} resolved`, {
          description: `${remaining.length} more ${remaining.length === 1 ? 'file' : 'files'} to resolve`,
        });
        openConflict(remaining[0]);
        await onResolved();
      } else {
        openConflict(null);
        await onResolved();
        const stateAfter = useRepo.getState().repo?.state;
        const stillConflicted = useRepo.getState().conflicts.length;
        if (stillConflicted === 0) {
          const outcome = await continueSequencerAfterConflicts(path, stateAfter ?? repoState);
          if (outcome) {
            toastOutcome(
              outcome,
              (stateAfter ?? repoState) === 'rebase' ? 'Rebase continued' : 'Merge continued',
            );
            await onResolved();
            return;
          }
        }
        toast.success(`${basename(file)} resolved`, {
          description: `All conflicts resolved. ${finishHint(stateAfter ?? repoState)}`,
        });
      }
    } catch (error) {
      failToast('Save', error);
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    const target = e.target as HTMLElement;
    const editable = target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void save();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z') {
      e.stopPropagation();
      return;
    }
    if (e.key === 'Escape' && findOpen) {
      e.preventDefault();
      e.stopPropagation();
      setFindOpen(false);
      return;
    }
    if (editable) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (aiText !== null || aiBusy || suggestBusy) {
        if (aiBusy) stopExplain();
        if (suggestBusy) stopSuggest();
        setAiText(null);
        return;
      }
      void requestClose();
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      jump(e.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (!mod && !e.altKey && /^[abAB]$/.test(e.key)) {
      const index = conflictIndices[activeConflict];
      if (index === undefined) return;
      e.preventDefault();
      void toggleBlockSide(index, e.key.toLowerCase() === 'a' ? 'current' : 'incoming');
    }
  };

  const renderRevertAction = (index: number) => (
    <span className="absolute right-2 top-0.5 z-10 flex items-center opacity-0 transition-opacity group-hover:opacity-100">
      <Hint label="Discard the hand edit and rebuild from the checkboxes">
        <Button
          variant="ghost"
          size="icon-sm"
          className="h-5 w-5 border border-border bg-surface shadow-soft"
          aria-label="Discard the hand edit for this conflict"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            void revertEdit(index);
          }}
        >
          <RotateCcw className="size-3" />
        </Button>
      </Hint>
    </span>
  );

  const renderDeletedRow = (index: number, side: Side | null) => (
    <div
      className={cn(
        'group relative flex cursor-text items-start gap-2 px-2 transition-shadow hover:ring-1 hover:ring-inset hover:ring-primary/40',
        side === 'current' ? 'bg-info/5' : side === 'incoming' ? 'bg-success/5' : 'bg-primary/5',
      )}
      onMouseDown={(e) => {
        e.preventDefault();
        startEdit(index, lineFromEvent(e));
      }}
    >
      <LineNo n={null} />
      {side === null ? (
        <span className="flex w-4 shrink-0 items-center justify-center leading-5">
          <Pencil className="size-3 text-primary" />
        </span>
      ) : (
        <span className="flex w-4 shrink-0 justify-center pt-1.5">
          <span className={cn('h-2.5 w-0.5 rounded-full', side === 'current' ? 'bg-info' : 'bg-success')} />
        </span>
      )}
      <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs italic leading-5 text-faint">
        (section deleted)
      </pre>
      {side === null && renderRevertAction(index)}
    </div>
  );

  const renderBlockEditor = (index: number) => {
    const draftLines = editDraft.split('\n');
    const start = outputStarts.get(index) ?? 1;
    return (
      <div className="flex items-start px-2">
        <div className="flex shrink-0 flex-col" aria-hidden>
          {draftLines.map((_, li) => (
            <div key={li} className="flex items-start gap-2">
              <LineNo n={start + li} />
              <span className="flex w-4 shrink-0 justify-center pt-1.5">
                <span className="h-2.5 w-0.5 rounded-full bg-primary" />
              </span>
            </div>
          ))}
        </div>
        <textarea
          ref={(el) => {
            const session = editSessionRef.current;
            if (el && session && session.block === index && !session.focused) {
              session.focused = true;
              el.focus();
              const lines = el.value.split('\n');
              const line = Math.min(session.caretLine, lines.length - 1);
              const offset = lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0);
              el.setSelectionRange(offset, offset);
            }
          }}
          value={editDraft}
          onChange={(e) => {
            setEditDraft(e.target.value);
            setBlockEdits((prev) => new Map(prev).set(index, e.target.value));
          }}
          onBlur={() => {
            if (editSessionRef.current?.block === index) closeEditor(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              closeEditor(true);
            } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              closeEditor(false);
            }
          }}
          spellCheck={false}
          rows={Math.max(draftLines.length, 1)}
          aria-label="Hand-edited result for this conflict"
          className={cn(
            'ml-2 min-w-0 flex-1 resize-none overflow-hidden bg-transparent p-0 font-mono text-xs leading-5 text-foreground',
            'focus:outline-none',
          )}
        />
      </div>
    );
  };

  const renderUnresolvedLine = (index: number, text: string, lineNo: number, first: boolean, ranges?: SearchRange[]) => (
    <div
      data-line={lineNo - (outputStarts.get(index) ?? 1)}
      className="flex cursor-text items-start gap-2 border-l-2 border-danger bg-danger/5 px-2 transition-colors hover:bg-danger/10"
      title="Unresolved conflict — click to edit the result, or pick lines above"
      onMouseDown={(e) => {
        e.preventDefault();
        startEdit(index, lineFromEvent(e));
      }}
    >
      <LineNo n={lineNo} />
      <span className="w-3.5 shrink-0" />
      <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs italic leading-5 text-faint">
        <HighlightedText text={text} ranges={ranges} />
      </pre>
      {first && (
        <span className="shrink-0 select-none whitespace-nowrap pl-3 text-[10px] font-medium leading-5 text-danger/80">
          Conflict {conflictIndices.indexOf(index) + 1} · unresolved
        </span>
      )}
    </div>
  );

  const renderSuggestedLine = (index: number, text: string, lineNo: number, first: boolean, ranges?: SearchRange[]) => (
    <div className="flex items-start gap-2 border-l-2 border-dashed border-primary/60 bg-primary/5 px-2">
      <LineNo n={lineNo} />
      <span className="flex w-4 shrink-0 justify-center pt-1.5">
        <span className="h-2.5 w-0.5 rounded-full bg-primary" />
      </span>
      <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5">
        <HighlightedText text={text} ranges={ranges} />
      </pre>
      {first && (
        <span className="flex shrink-0 items-center gap-1 py-0.5">
          <Button size="sm" className="h-6 px-2 text-[11px]" onClick={() => acceptSuggestion(index)}>
            Accept
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            onClick={() => editSuggestion(index)}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-[11px]"
            onClick={() => discardSuggestion(index)}
          >
            Discard
          </Button>
        </span>
      )}
    </div>
  );

  const renderSuggestNote = (index: number) => {
    const suggestion = suggestions.get(index);
    if (!suggestion) return null;
    return (
      <div className="flex items-start gap-2 border-l-2 border-dashed border-primary/60 bg-primary/5 px-2 pb-1.5">
        <LineNo n={null} />
        <span className="w-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="mb-0.5 flex flex-wrap items-center gap-1.5">
            <Badge tone={CONFIDENCE_TONE[suggestion.confidence]}>{suggestion.confidence} confidence</Badge>
            <span className="text-[10px] text-faint">AI suggestion — preview only, nothing staged</span>
          </div>
          {suggestion.rationale ? (
            <AiText text={suggestion.rationale} className="text-[11px] leading-relaxed text-muted" />
          ) : null}
        </div>
      </div>
    );
  };

  const renderOutputRow = (row: OutputRow) => {
    const ranges = findRanges.get(`result:${row.key}`);
    switch (row.kind) {
      case 'text':
        return (
          <div className="flex items-start px-2">
            <LineNo n={row.lineNo} />
            <span className="w-4 shrink-0" />
            <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-muted">
              <HighlightedText text={row.text} ranges={ranges} />
            </pre>
          </div>
        );
      case 'editor':
        return renderBlockEditor(row.block);
      case 'unresolved':
        return renderUnresolvedLine(row.block, row.text, row.lineNo, row.first, ranges);
      case 'suggested':
        return renderSuggestedLine(row.block, row.text, row.lineNo, row.first, ranges);
      case 'suggest-note':
        return renderSuggestNote(row.block);
      case 'deleted':
        return renderDeletedRow(row.block, row.side);
      case 'edited':
        return (
          <div
            data-line={row.lineNo - (outputStarts.get(row.block) ?? 1)}
            className="group relative flex cursor-text items-start gap-2 bg-primary/5 px-2 transition-shadow hover:ring-1 hover:ring-inset hover:ring-primary/40"
            onMouseDown={(e) => {
              e.preventDefault();
              startEdit(row.block, lineFromEvent(e));
            }}
          >
            <LineNo n={row.lineNo} />
            <span className="flex w-4 shrink-0 items-center justify-center leading-5">
              <Pencil className="size-3 text-primary" />
            </span>
            <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5">
              <HighlightedText text={row.text} ranges={ranges} />
            </pre>
            {row.first && renderRevertAction(row.block)}
          </div>
        );
      case 'pick':
        return (
          <div
            data-line={row.lineNo - (outputStarts.get(row.block) ?? 1)}
            className={cn(
              'flex cursor-text items-start gap-2 px-2 transition-shadow hover:ring-1 hover:ring-inset hover:ring-primary/40',
              row.side === 'current' ? 'bg-info/5' : 'bg-success/5',
            )}
            onMouseDown={(e) => {
              e.preventDefault();
              startEdit(row.block, lineFromEvent(e));
            }}
          >
            <LineNo n={row.lineNo} />
            <span className="flex w-4 shrink-0 justify-center pt-1.5">
              <span className={cn('h-2.5 w-0.5 rounded-full', row.side === 'current' ? 'bg-info' : 'bg-success')} />
            </span>
            <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5">
              <HighlightedText text={row.text} ranges={ranges} />
            </pre>
          </div>
        );
    }
  };

  const renderLineControl = (index: number, side: Side, li: number, lineCount: number) => {
    const middle = Math.floor((lineCount - 1) / 2);
    if (li === middle) {
      const edited = blockEdits.has(index);
      const checked = edited
        ? false
        : sideFullyPicked(index, side)
          ? true
          : sidePartlyPicked(index, side)
            ? 'indeterminate'
            : false;
      return (
        <Checkbox
          className="mt-1"
          checked={checked}
          onCheckedChange={() => void toggleBlockSide(index, side)}
          onClick={(e) => e.stopPropagation()}
          aria-label={
            side === 'current'
              ? 'Take all lines from A for this conflict'
              : 'Take all lines from B for this conflict'
          }
        />
      );
    }
    const picked = isPicked(index, side, li);
    return (
      <button
        type="button"
        className={cn(
          'mt-1 flex size-4 shrink-0 items-center justify-center rounded transition-opacity',
          picked
            ? side === 'current'
              ? 'text-info'
              : 'text-success'
            : 'text-muted opacity-0 hover:bg-surface-raised group-hover/line:opacity-100 focus-visible:opacity-100',
        )}
        aria-label={`Take line ${li + 1} from ${side}`}
        onClick={(e) => {
          e.stopPropagation();
          void toggleLine(index, side, li);
        }}
      >
        {picked ? <Check className="size-3" /> : <Plus className="size-3" />}
      </button>
    );
  };

  const renderSideLine = (block: ConflictBlock, index: number, side: Side, li: number) => {
    const lines = side === 'current' ? block.current : block.incoming;
    const paneCls =
      side === 'current' ? 'border-l-2 border-r border-border-subtle border-l-info/60' : 'border-l-2 border-l-success/60';
    const start = paneModel.lineStart.get(index);
    const first = start ? (side === 'current' ? start.a : start.b) : null;
    const ranges = findRanges.get(`${side === 'current' ? 'c' : 'i'}${index}:${li}`);
    if (lines.length === 0) {
      return (
        <div className={cn('min-w-0', paneCls)}>
          {li === 0 && (
            <label className="flex cursor-pointer items-center gap-2 px-3 py-1">
              <Checkbox
                checked={isPicked(index, side, EMPTY_SIDE)}
                onCheckedChange={() => void toggleLine(index, side, EMPTY_SIDE)}
                aria-label={`Take empty ${side} side (deletes this section)`}
              />
              <span className="font-mono text-xs italic leading-5 text-faint">(no lines — deletes this section)</span>
            </label>
          )}
        </div>
      );
    }
    if (li >= lines.length) return <div className={cn('min-w-0', paneCls)} />;
    return (
      <div className={cn('min-w-0', paneCls)}>
        <div
          role="button"
          tabIndex={-1}
          className={cn(
            'group/line flex cursor-pointer items-start gap-2 px-3 py-0.5 transition-colors',
            isPicked(index, side, li)
              ? side === 'current'
                ? 'bg-info/10'
                : 'bg-success/10'
              : 'hover:bg-surface-raised/60',
          )}
          onClick={() => void toggleLine(index, side, li)}
        >
          {renderLineControl(index, side, li, lines.length)}
          <LineNo n={first === null ? null : first + li} />
          <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5">
            <HighlightedText text={lines[li]} ranges={ranges} />
          </pre>
        </div>
      </div>
    );
  };

  const renderTextPair = (block: number, li: number, text: string) => {
    const ranges = findRanges.get(`t${block}:${li}`);
    return (
      <div className="grid grid-cols-2">
        <div className="flex min-w-0 items-start gap-2 border-r border-border-subtle px-3">
          <span className="mt-1 w-4 shrink-0" />
          <LineNo n={(paneModel.lineStart.get(block)?.a ?? 1) + li} />
          <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-faint">
            <HighlightedText text={text} ranges={ranges} />
          </pre>
        </div>
        <div className="flex min-w-0 items-start gap-2 px-3">
          <span className="mt-1 w-4 shrink-0" />
          <LineNo n={(paneModel.lineStart.get(block)?.b ?? 1) + li} />
          <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words font-mono text-xs leading-5 text-faint">
            <HighlightedText text={text} ranges={ranges} />
          </pre>
        </div>
      </div>
    );
  };

  const renderPaneRow = (row: PaneRow) => {
    if (!blocks) return null;
    const block = blocks[row.block];
    if (row.kind === 'text') return renderTextPair(row.block, row.li, row.text);
    if (block.kind !== 'conflict') return renderTextPair(row.block, 0, '');
    const active = conflictIndices[activeConflict] === row.block;
    if (row.kind === 'header') {
      const state = blockState(row.block);
      return (
        <div
          className={cn(
            'relative border-x border-t',
            active ? 'border-x-primary/50 border-t-primary/50' : 'border-x-transparent border-t-border-subtle',
          )}
        >
          <div className="flex items-center gap-2 bg-surface-raised/40 px-3 py-1 pr-14">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">
              Conflict {conflictIndices.indexOf(row.block) + 1}
            </span>
            {state !== 'unresolved' && (
              <span
                className={cn(
                  'flex items-center gap-1 text-[10px] font-medium',
                  state === 'edited' ? 'text-primary' : 'text-success',
                )}
              >
                {state === 'edited' ? <Pencil className="size-2.5" /> : <Check className="size-3" />}
                {state === 'edited' ? 'edited by hand' : 'resolved'}
              </span>
            )}
          </div>
          <span className="absolute right-1 top-0.5 z-10 flex items-center">
            <Hint label={suggestSkip ?? 'Suggest a resolution with AI'}>
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6"
                disabled={suggestBusy || aiBusy}
                aria-label="Suggest a resolution with AI"
                onClick={() => void suggestOne(row.block)}
              >
                {suggestBlock === row.block ? (
                  <RunesLoader size={14} glyphs={1} />
                ) : (
                  <WandSparkles className="size-3 text-primary" />
                )}
              </Button>
            </Hint>
            <Hint label="Explain this conflict with AI">
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-6 w-6"
                disabled={aiBusy}
                aria-label="Explain this conflict with AI"
                onClick={() => void explain(block.current.join('\n'), block.incoming.join('\n'))}
              >
                {aiBusy ? (
                  <RunesLoader size={14} glyphs={1} />
                ) : (
                  <Sparkles className="size-3 text-primary" />
                )}
              </Button>
            </Hint>
          </span>
        </div>
      );
    }
    return (
      <div
        className={cn(
          'relative border-x',
          active ? 'border-x-primary/50' : 'border-x-transparent',
          row.last && cn('border-b', active ? 'border-b-primary/50' : 'border-b-border-subtle'),
        )}
      >
        <div className="grid grid-cols-2">
          {renderSideLine(block, row.block, 'current', row.li)}
          {renderSideLine(block, row.block, 'incoming', row.li)}
        </div>
      </div>
    );
  };

  const paneRowKey = (row: PaneRow) => (row.kind === 'header' ? `h${row.block}` : `${row.kind[0]}${row.block}:${row.li}`);

  const resultStatus =
    total === 0
      ? 'No conflict markers in this file. Mark it resolved to keep it as it is.'
      : resolvedCount === total
        ? 'Ready to mark resolved. Click any result line to edit it by hand.'
        : 'Pick lines from A and B above. Click any result line to edit it by hand.';

  if (imageConflict) {
    return <ImageConflictResolver file={file} data={imageConflict} onResolved={onResolved} />;
  }

  return (
    <motion.div
      ref={overlayRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-background outline-none"
      style={{ ['--gutter' as string]: `${gutterWidth(paneModel.lastLine)}px` }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      role="dialog"
      aria-modal="true"
      aria-label={`Resolve conflicts in ${file}`}
      onKeyDown={onKeyDown}
    >
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-border-subtle bg-surface px-4">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-danger/15 text-danger">
          <GitMerge className="size-4" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Resolve conflicts</p>
          <p className="flex min-w-0 items-baseline gap-1.5 text-sm">
            <span className="max-w-full shrink-0 truncate font-semibold text-foreground">{basename(file)}</span>
            {dirname(file) && <span className="min-w-0 truncate font-mono text-[11px] text-faint">{dirname(file)}</span>}
          </p>
        </div>
        {conflicts.length > 1 && fileIndex >= 0 && (
          <span className="flex shrink-0 items-center gap-0.5 rounded-md border border-border-subtle bg-surface-raised/60 px-1">
            <Hint label="Previous conflicted file">
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-5 w-5"
                aria-label="Previous file"
                onClick={() => void switchFile(-1)}
              >
                <ChevronLeft className="size-3.5" />
              </Button>
            </Hint>
            <span className="whitespace-nowrap px-1 text-[10px] font-medium tabular-nums text-muted">
              File {fileIndex + 1} of {conflicts.length}
            </span>
            <Hint label="Next conflicted file">
              <Button
                variant="ghost"
                size="icon-sm"
                className="h-5 w-5"
                aria-label="Next file"
                onClick={() => void switchFile(1)}
              >
                <ChevronRight className="size-3.5" />
              </Button>
            </Hint>
          </span>
        )}
        {total > 0 && (
          <div className="flex shrink-0 items-center gap-2" aria-label={`${resolvedCount} of ${total} conflicts resolved`}>
            <span className="h-1.5 w-28 overflow-hidden rounded-full bg-surface-raised">
              <span
                className={cn(
                  'block h-full rounded-full transition-[width] duration-300',
                  resolvedCount === total ? 'bg-success' : 'bg-primary',
                )}
                style={{ width: `${Math.round((resolvedCount / total) * 100)}%` }}
              />
            </span>
            <span className={cn('text-xs tabular-nums', resolvedCount === total ? 'text-success' : 'text-muted')}>
              {resolvedCount} of {total} resolved
            </span>
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          <Hint
            label={
              <span className="flex items-center gap-1">
                Find in current, incoming and result <Kbd>{modKey()}F</Kbd>
              </span>
            }
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label="Find in current, incoming and result"
              className={cn(findOpen && 'bg-surface-raised text-primary')}
              onClick={() => {
                setFindOpen(true);
                requestAnimationFrame(() => findInputRef.current?.select());
              }}
            >
              <Search className="size-4" />
            </Button>
          </Hint>
          <Hint
            label={
              manualHasMarkers || (manualText === null && blockEditsHaveMarkers) ? (
                'Remove the remaining <<<<<<< markers from the result first'
              ) : !canSave ? (
                'Pick lines for every conflict (or edit the result by hand) first'
              ) : (
                <span className="flex items-center gap-1.5">
                  Write the result and mark the file resolved <Kbd>{modKey()}⏎</Kbd>
                </span>
              )
            }
          >
            <span>
              <Button size="sm" disabled={!canSave || saving} onClick={() => void save()}>
                {saving ? <Spinner className="text-primary-foreground" /> : <Check />}
                Mark resolved
              </Button>
            </span>
          </Hint>
          {!imageConflict && (
            <Hint
              label={
                baseUnavailableReason === 'too_large'
                  ? 'Merge base is too large to preview'
                  : baseUnavailableReason === 'not_utf8'
                    ? 'Merge base is not UTF-8 text'
                    : baseUnavailableReason === 'index_error'
                      ? 'Could not read the merge base from the index'
                      : baseUnavailableReason === 'binary'
                        ? 'Merge base is binary'
                        : baseUnavailable
                          ? 'No merge base version for this file'
                          : 'Show or hide the merge base'
              }
            >
              <Button
                variant="ghost"
                size="sm"
                disabled={baseUnavailable}
                aria-pressed={showBase}
                onClick={() => setShowBase((value) => !value)}
              >
                {showBase ? 'Hide base' : 'Show base'}
              </Button>
            </Hint>
          )}
          <Hint label="Close">
            <Button variant="ghost" size="icon" aria-label="Close" onClick={() => void requestClose()}>
              <X />
            </Button>
          </Hint>
        </div>
      </header>

      {findOpen && (
        <FindBar
          className="right-4 top-[3.75rem] z-30"
          inputRef={findInputRef}
          query={findQuery}
          onQueryChange={setFindQuery}
          caseSensitive={findCase}
          onToggleCase={() => setFindCase((value) => !value)}
          current={findIndex}
          total={findMatches.length}
          onPrev={() =>
            findMatches.length > 0 &&
            setFindCurrent((value) => (value - 1 + findMatches.length) % findMatches.length)
          }
          onNext={() =>
            findMatches.length > 0 &&
            setFindCurrent((value) => (value + 1) % findMatches.length)
          }
          onClose={() => setFindOpen(false)}
          placeholder="Find in A, B and result…"
          scope={findMatches[findIndex] ? FIND_AREA_LABEL[findMatches[findIndex].area] : undefined}
        />
      )}

      {!blocks ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="size-6" />
        </div>
      ) : (
        <PanelGroup direction="vertical" autoSaveId="gitmoire-conflict" className="min-h-0 flex-1">
          <Panel defaultSize={60} minSize={25} className="relative">
            <div ref={topScrollRef} className="relative h-full overflow-y-auto pb-6">
              {showBase && !baseUnavailable && baseText !== null && (
                <motion.section
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  className="overflow-hidden border-b border-border-subtle bg-surface-raised"
                >
                  <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-1.5">
                    <Badge tone="neutral">Base</Badge>
                    <span className="text-xs text-muted">Common ancestor</span>
                  </div>
                  {baseText.length === 0 ? (
                    <p className="px-3 py-2 text-xs text-muted">Base file is empty.</p>
                  ) : (
                    <pre className="max-h-40 overflow-auto px-3 py-2 font-mono text-xs text-muted [overflow-wrap:anywhere]">
                      {baseText}
                    </pre>
                  )}
                </motion.section>
              )}
              <div className="sticky top-0 z-10 grid grid-cols-2 border-b border-border-subtle bg-surface">
                <label className="flex cursor-pointer items-center gap-2 border-r border-t-2 border-border-subtle border-t-info/60 px-3 py-1.5">
                  <Checkbox
                    checked={allOfSidePicked('current')}
                    onCheckedChange={() => void togglePaneSide('current')}
                    aria-label="Take all lines from side A"
                  />
                  <Badge tone="info">A</Badge>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-info">{aLabel}</span>
                  <Hint label={sideHint(repoState, 'current')}>
                    <span className="shrink-0 cursor-help text-[10px] uppercase tracking-wide text-faint">current</span>
                  </Hint>
                </label>
                <label className="flex cursor-pointer items-center gap-2 border-t-2 border-t-success/60 px-3 py-1.5">
                  <Checkbox
                    checked={allOfSidePicked('incoming')}
                    onCheckedChange={() => void togglePaneSide('incoming')}
                    aria-label="Take all lines from side B"
                  />
                  <Badge tone="success">B</Badge>
                  <span className="min-w-0 flex-1 truncate text-xs font-medium text-success">{bLabel}</span>
                  <Hint label={sideHint(repoState, 'incoming')}>
                    <span className="shrink-0 cursor-help text-[10px] uppercase tracking-wide text-faint">incoming</span>
                  </Hint>
                </label>
              </div>
              {virtualized ? (
                <div ref={topListRef} className="relative" style={{ height: topVirtualizer.getTotalSize() }}>
                  {topVirtualizer.getVirtualItems().map((item) => (
                    <div
                      key={item.key}
                      ref={topVirtualizer.measureElement}
                      data-index={item.index}
                      data-cf-row={paneRowKey(paneModel.rows[item.index])}
                      className="absolute left-0 w-full"
                      style={{ transform: `translateY(${item.start - topMargin}px)` }}
                    >
                      {renderPaneRow(paneModel.rows[item.index])}
                    </div>
                  ))}
                </div>
              ) : (
                <div ref={topListRef}>
                  {paneModel.rows.map((row) => (
                    <div
                      key={paneRowKey(row)}
                      data-cf-row={paneRowKey(row)}
                      ref={row.kind === 'header' ? registerBlock(row.block) : undefined}
                    >
                      {renderPaneRow(row)}
                    </div>
                  ))}
                </div>
              )}
            </div>
            {(aiBusy || aiText) && (
              <div className="absolute bottom-3 right-3 z-20 flex max-h-[60%] w-[min(480px,90%)] flex-col overflow-hidden rounded-md border border-primary/30 bg-surface-overlay shadow-soft">
                <div className="flex shrink-0 items-center gap-2 border-b border-border-subtle px-3 py-1.5">
                  <Sparkles className="size-3.5 text-primary" />
                  <span className="text-xs font-semibold">{aiBusy ? 'Explaining conflict…' : 'AI explanation'}</span>
                  <Hint label={aiBusy ? 'Stop explaining' : 'Dismiss'}>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="ml-auto h-5 w-5"
                      aria-label={aiBusy ? 'Stop the AI explanation' : 'Dismiss AI explanation'}
                      onClick={() => (aiBusy ? stopExplain() : setAiText(null))}
                    >
                      <X className="size-3" />
                    </Button>
                  </Hint>
                </div>
                {aiBusy && !aiText ? (
                  <div className="flex items-center gap-2 px-3 py-3 text-xs text-muted">
                    <Logo size={16} animated="loop" className="logo-draw-loop shrink-0" /> Reading both sides of the
                    conflict…
                  </div>
                ) : (
                  <div className="overflow-y-auto px-3 py-2 text-xs leading-relaxed">
                    <AiText text={aiText ?? ''} />
                  </div>
                )}
              </div>
            )}
          </Panel>
          <PanelResizeHandle className="group relative h-1.5 shrink-0 cursor-row-resize">
            <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border transition-colors group-hover:bg-primary/60 group-data-[resize-handle-state=drag]:bg-primary" />
          </PanelResizeHandle>
          <Panel defaultSize={40} minSize={20} className="relative flex flex-col">
            <div className="flex items-center gap-2 border-b border-border-subtle bg-surface px-3 py-1.5">
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Result</span>
              {total > 0 && (
                <span className="flex items-center gap-0.5 rounded-md border border-border-subtle bg-surface-raised/60 px-1">
                  <Hint label="Previous conflict (↑)">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-5 w-5"
                      aria-label="Previous conflict"
                      onClick={() => jump(-1)}
                    >
                      <ChevronUp className="size-3.5" />
                    </Button>
                  </Hint>
                  <span className="whitespace-nowrap px-1 text-[10px] font-medium tabular-nums text-muted">
                    Conflict {activeConflict + 1} of {total}
                  </span>
                  <Hint label="Next conflict (↓)">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="h-5 w-5"
                      aria-label="Next conflict"
                      onClick={() => jump(1)}
                    >
                      <ChevronDown className="size-3.5" />
                    </Button>
                  </Hint>
                </span>
              )}
              {manualText !== null ? (
                <>
                  <Badge tone="primary">
                    <Pencil className="size-2.5" /> edited by hand
                  </Badge>
                  {manualHasMarkers && <Badge tone="danger">markers remain</Badge>}
                </>
              ) : (
                <>
                  <span className="min-w-0 truncate text-[10px] text-faint">{resultStatus}</span>
                  {blockEdits.size > 0 && (
                    <Badge tone="primary" className="shrink-0">
                      <Pencil className="size-2.5" /> {blockEdits.size} edited by hand
                    </Badge>
                  )}
                </>
              )}
              <span className="ml-auto flex shrink-0 items-center gap-1">
                {suggestBusy ? (
                  <span className="flex shrink-0 items-center gap-1.5">
                    {suggestProgress && (
                      <span className="whitespace-nowrap text-[10px] tabular-nums text-muted">
                        Suggesting {suggestProgress.done} of {suggestProgress.total}
                      </span>
                    )}
                    <Button variant="ghost" size="sm" onClick={stopSuggest} aria-label="Stop the AI suggestion">
                      Stop
                    </Button>
                  </span>
                ) : (
                  total > 0 && (
                    <Hint label={suggestSkip ?? 'Suggest resolutions for every unresolved conflict, one by one'}>
                      <Button variant="ghost" size="sm" disabled={aiBusy} onClick={() => void suggestAll()}>
                        <WandSparkles className="size-3.5" />
                        Suggest all
                      </Button>
                    </Hint>
                  )
                )}
                {manualText === null ? (
                  <Hint label="Edit the whole result by hand">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Edit output by hand"
                      onClick={() => {
                        setEditingBlock(null);
                        setManualText(buildResult());
                      }}
                    >
                      <Pencil className="size-3.5" />
                    </Button>
                  </Hint>
                ) : (
                  <Hint label="Discard the hand-written result and rebuild from the checkboxes">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Reset manual edits"
                      onClick={() => void discardManual()}
                    >
                      <RotateCcw className="size-3.5" />
                    </Button>
                  </Hint>
                )}
                <Hint label="Clear every pick and start over">
                  <Button variant="ghost" size="sm" onClick={() => void reset()}>
                    Reset
                  </Button>
                </Hint>
              </span>
            </div>
            {manualText !== null ? (
              <textarea
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                spellCheck={false}
                aria-label="Resolved file content (editable)"
                className={cn(
                  'min-h-0 flex-1 resize-none bg-transparent px-4 py-2 font-mono text-xs leading-5 text-foreground',
                  'focus:outline-none focus:ring-1 focus:ring-inset focus:ring-primary/40',
                )}
              />
            ) : (
              <div ref={outputScrollRef} className="relative min-h-0 flex-1 overflow-y-auto py-1">
                {virtualized ? (
                  <div ref={outputListRef} className="relative" style={{ height: outputVirtualizer.getTotalSize() }}>
                    {outputVirtualizer.getVirtualItems().map((item) => (
                      <div
                        key={item.key}
                        ref={outputVirtualizer.measureElement}
                        data-index={item.index}
                        data-cf-row={outputModel.rows[item.index].key}
                        className="absolute left-0 w-full"
                        style={{ transform: `translateY(${item.start - outputMargin}px)` }}
                      >
                        {renderOutputRow(outputModel.rows[item.index])}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div ref={outputListRef}>
                    {outputModel.rows.map((row, i) => (
                      <div
                        key={row.key}
                        data-cf-row={row.key}
                        ref={
                          row.kind !== 'text' && outputModel.blockRow.get(row.block) === i
                            ? registerOutputBlock(row.block)
                            : undefined
                        }
                      >
                        {renderOutputRow(row)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </Panel>
        </PanelGroup>
      )}
    </motion.div>
  );
}
