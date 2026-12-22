import { memo, useState } from 'react';
import type { GraphRow as GraphRowData, RefInfo, WorktreeInfo } from '@darkmagicstudios/core';
import { Badge, HoverCard, HoverCardContent, HoverCardTrigger, cn } from '@darkmagicstudios/design-system';
import {
  Archive,
  Check,
  Cloud,
  FolderTree,
  GitMerge,
  GitPullRequest,
  Monitor,
  Shield,
  Tag as TagIcon,
} from 'lucide-react';
import type { CommitInfo, PullRequestInfo } from '@darkmagicstudios/core';
import { Avatar } from '@/components/Avatar';
import { toast } from 'sonner';
import { formatDate, timeAgo } from '@/shared/utils';
import { DEFAULT_GRAPH_COLUMNS, type GraphColumns } from '@/features/ui/store';
import {
  AVATAR_SIZE,
  LANE_WIDTH,
  NODE_HALO,
  NODE_RING,
  ROW_HEIGHT,
  closingRailPath,
  laneX,
  mergeRailPath,
  nodeInset,
  pinnedNodeBounds,
} from '@/features/graph/laneGeometry';

export const REF_COL_WIDTH = 150;
export const GUTTER_GAP = 10;
export const AUTHOR_COL_WIDTH = 112;
const OVERFLOW_BADGE_WIDTH = 34;
const REF_STACK_SIDE_OFFSET = -ROW_HEIGHT;
const REF_STACK_ALIGN_OFFSET = -5;
const CHAR_WIDTH = 6.4;
const CHIP_PADDING = 18;
const CHIP_ICON = 14;
const NODE_RADIUS = 4;
const TAIL_HEIGHT = 22;

export function laneColor(color: number): string {
  return `hsl(var(--graph-${color % 10}))`;
}

export function laneTint(color: number, alpha: number): string {
  return `hsl(var(--graph-${color % 10}) / ${alpha})`;
}

export function GraphTailDefs() {
  return (
    <svg width={0} height={0} className="absolute" aria-hidden>
      <defs>
        {Array.from({ length: 10 }, (_, i) => (
          <linearGradient key={i} id={`graph-tail-${i}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={laneColor(i)} stopOpacity={0.18} />
            <stop offset="0.55" stopColor={laneColor(i)} stopOpacity={0.07} />
            <stop offset="1" stopColor={laneColor(i)} stopOpacity={0.03} />
          </linearGradient>
        ))}
        {Array.from({ length: 10 }, (_, i) => (
          <linearGradient key={`edge-${i}`} id={`graph-tail-edge-${i}`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor={laneColor(i)} stopOpacity={0} />
            <stop offset="0.6" stopColor={laneColor(i)} stopOpacity={0} />
            <stop offset="1" stopColor={laneColor(i)} stopOpacity={0.32} />
          </linearGradient>
        ))}
      </defs>
    </svg>
  );
}

const CY = ROW_HEIGHT / 2;

function StashNode({ color }: { color?: number }) {
  return (
    <span
      role="img"
      aria-label="Stash"
      className="flex items-center justify-center"
      style={{
        width: AVATAR_SIZE,
        height: AVATAR_SIZE,
        color: color === undefined ? 'hsl(var(--muted-foreground))' : laneColor(color),
      }}
    >
      <Archive className="size-3" />
    </span>
  );
}


function GraphGutter({
  row,
  width,
  contentWidth,
  laneWidth,
  author,
  oid,
  hasRefs,
  isStash,
  showTail,
}: {
  row: GraphRowData;
  width: number;
  contentWidth: number;
  laneWidth: number;
  author: CommitInfo['author'];
  oid: string;
  hasRefs: boolean;
  isStash: boolean;
  showTail: boolean;
}) {
  const { node, passing } = row;
  const x = (lane: number) => laneX(lane, laneWidth);
  const nx = Math.min(x(node.lane), contentWidth - nodeInset);
  const total = width + GUTTER_GAP;
  const span = Math.max(contentWidth, width) + GUTTER_GAP;
  const pan = 'var(--graph-pan, 0px)';
  const bounds = pinnedNodeBounds(width);
  const avatarLeft = `clamp(${bounds.min}px, calc(${nx - AVATAR_SIZE / 2}px - ${pan}), ${bounds.max}px)`;
  const connectorWidth = `clamp(0px, calc(${nx}px - ${pan}), ${width}px)`;
  return (
    <div
      className="relative shrink-0 overflow-hidden"
      style={{ width: total, height: ROW_HEIGHT }}
      data-graph-gutter
    >
      <svg width={total} height={ROW_HEIGHT} aria-hidden>
        {hasRefs && (
          <rect
            x={0}
            y={CY}
            height={1}
            fill={laneColor(node.color)}
            fillOpacity={0.45}
            style={{ width: connectorWidth }}
          />
        )}
        <g style={{ transform: `translateX(calc(${pan} * -1))` }}>
          {showTail && (
            <>
              <rect
                data-graph-tail
                x={nx}
                y={CY - TAIL_HEIGHT / 2}
                width={Math.max(0, span - nx - 1)}
                height={TAIL_HEIGHT}
                rx={TAIL_HEIGHT / 2}
                fill={`url(#graph-tail-${node.color % 10})`}
              />
              <rect
                x={nx + 0.5}
                y={CY - TAIL_HEIGHT / 2 + 0.5}
                width={Math.max(0, span - nx - 2)}
                height={TAIL_HEIGHT - 1}
                rx={(TAIL_HEIGHT - 1) / 2}
                fill="none"
                stroke={`url(#graph-tail-edge-${node.color % 10})`}
                strokeWidth={1}
              />
            </>
          )}
          {passing.map((p) => (
            <line
              key={`p${p.lane}`}
              x1={x(p.lane)}
              y1={0}
              x2={x(p.lane)}
              y2={ROW_HEIGHT}
              stroke={laneColor(p.color)}
              strokeWidth={2}
            />
          ))}
          {node.closing.map((c) => (
            <path
              key={`c${c.lane}`}
              d={closingRailPath(x(c.lane), nx, CY)}
              stroke={laneColor(c.color)}
              strokeWidth={2}
              fill="none"
            />
          ))}
          {node.merges.map((m) => (
            <path
              key={`m${m.lane}`}
              d={mergeRailPath(nx, x(m.lane), CY, ROW_HEIGHT)}
              stroke={laneColor(m.color)}
              strokeWidth={2}
              fill="none"
            />
          ))}
          {node.hasIncoming && (
            <line x1={nx} y1={0} x2={nx} y2={CY} stroke={laneColor(node.color)} strokeWidth={2} />
          )}
          {node.continues && (
            <line x1={nx} y1={CY} x2={nx} y2={ROW_HEIGHT} stroke={laneColor(node.color)} strokeWidth={2} />
          )}
          {node.isMerge && (
            <circle
              cx={nx}
              cy={CY}
              r={NODE_RADIUS - 0.5}
              fill="hsl(var(--surface))"
              stroke={laneColor(node.color)}
              strokeWidth={2}
            />
          )}
        </g>
      </svg>
      {!node.isMerge && (
        <span
          className="absolute overflow-hidden rounded-full"
          title={isStash ? 'Stash' : author.name}
          style={{
            left: avatarLeft,
            top: CY - AVATAR_SIZE / 2,
            width: AVATAR_SIZE,
            height: AVATAR_SIZE,
            boxShadow: `0 0 0 ${NODE_HALO}px hsl(var(--background)), 0 0 0 ${NODE_HALO + NODE_RING}px ${laneColor(node.color)}`,
            background: 'hsl(var(--surface))',
            outline: isStash ? `1.5px dashed ${laneColor(node.color)}` : undefined,
            outlineOffset: isStash ? -1.5 : undefined,
          }}
        >
          {isStash ? <StashNode color={node.color} /> : <Avatar name={author.name} email={author.email} oid={oid} size={AVATAR_SIZE} />}
        </span>
      )}
    </div>
  );
}

export interface RefGroup {
  label: string;
  primary: RefInfo;
  local: boolean;
  remote: boolean;
  tag: boolean;
  detachedHead: boolean;
  stash?: boolean;
}

const groupRank = (g: RefGroup, headBranch: string | null) =>
  g.detachedHead ? 0 : g.local ? (g.label === headBranch ? 1 : 2) : g.remote ? 3 : g.stash ? 5 : 4;

export function groupRefs(refs: RefInfo[], headBranch: string | null = null): RefGroup[] {
  const out: RefGroup[] = [];
  const index = new Map<string, number>();
  const hasLocal = refs.some((r) => r.kind === 'localBranch');
  for (const ref of refs) {
    if (ref.kind === 'head') {
      if (!hasLocal) {
        out.push({ label: 'HEAD', primary: ref, local: false, remote: false, tag: false, detachedHead: true });
      }
    } else if (ref.kind === 'localBranch') {
      const i = index.get(ref.shorthand);
      if (i !== undefined) {
        out[i].local = true;
        out[i].primary = ref;
      } else {
        index.set(ref.shorthand, out.length);
        out.push({ label: ref.shorthand, primary: ref, local: true, remote: false, tag: false, detachedHead: false });
      }
    } else if (ref.kind === 'remoteBranch') {
      const base = ref.shorthand.split('/').slice(1).join('/') || ref.shorthand;
      const i = index.get(base);
      if (i !== undefined) {
        out[i].remote = true;
      } else {
        index.set(base, out.length);
        out.push({ label: base, primary: ref, local: false, remote: true, tag: false, detachedHead: false });
      }
    } else if (ref.kind === 'stash') {
      out.push({ label: ref.shorthand, primary: ref, local: false, remote: false, tag: false, detachedHead: false, stash: true });
    } else {
      out.push({ label: ref.shorthand, primary: ref, local: false, remote: false, tag: true, detachedHead: false });
    }
  }
  return out.sort((a, b) => groupRank(a, headBranch) - groupRank(b, headBranch));
}

export interface GraphWorktreeBadge {
  name: string;
  displayName: string;
  changedFileCount: number | null;
  isMissing: boolean;
}

export function worktreeBranchesKey(worktrees: readonly WorktreeInfo[]): string {
  return worktrees
    .filter((wt) => wt.branch && !wt.isCurrent)
    .map(
      (wt) =>
        `${wt.branch}\t${wt.name}\t${wt.displayName || wt.name}\t${wt.isMissing ? '1' : '0'}\t${wt.isMissing ? '' : (wt.changedFileCount ?? '')}`,
    )
    .join('\n');
}

export function parseWorktreeBranches(key: string): Map<string, GraphWorktreeBadge> {
  const map = new Map<string, GraphWorktreeBadge>();
  if (!key) return map;
  for (const entry of key.split('\n')) {
    const [branch, name, displayName, missingFlag, countRaw] = entry.split('\t');
    const isMissing = missingFlag === '1';
    const parsed = countRaw === '' || countRaw === undefined ? null : Number(countRaw);
    const changedFileCount =
      isMissing || parsed === null || Number.isNaN(parsed) ? null : parsed;
    map.set(branch, {
      name,
      displayName: displayName || name,
      changedFileCount,
      isMissing,
    });
  }
  return map;
}

export function worktreeDirtySummary(worktree: GraphWorktreeBadge | null | undefined): string | null {
  if (!worktree || worktree.isMissing || !worktree.changedFileCount || worktree.changedFileCount <= 0) return null;
  const count = worktree.changedFileCount;
  return `${count} uncommitted ${count === 1 ? 'change' : 'changes'} in worktree ${worktree.displayName}`;
}

export function estimateChipWidth(
  group: RefGroup,
  head: boolean,
  worktree?: GraphWorktreeBadge,
): number {
  const icons =
    (group.local ? 1 : 0) +
    (group.remote ? 1 : 0) +
    (group.tag ? 1 : 0) +
    (group.stash ? 1 : 0) +
    (head || group.detachedHead ? 1 : 0);
  const dirtyWidth =
    !head && worktree && !worktree.isMissing && (worktree.changedFileCount ?? 0) > 0
      ? 12 + String(worktree.changedFileCount).length * CHAR_WIDTH
      : 0;
  return Math.round(group.label.length * CHAR_WIDTH + CHIP_PADDING + icons * CHIP_ICON + dirtyWidth);
}

function fitGroups(
  groups: RefGroup[],
  available: number,
  isHead: boolean,
  worktrees?: ReadonlyMap<string, GraphWorktreeBadge>,
): RefGroup[] {
  if (groups.length <= 1) return groups;
  const shown: RefGroup[] = [];
  let used = 0;
  for (let i = 0; i < groups.length; i += 1) {
    const group = groups[i];
    const head = isHead && shown.length === 0 && group.local;
    const width = estimateChipWidth(group, head, group.local ? worktrees?.get(group.label) : undefined);
    const remainingAfter = groups.length - (i + 1);
    const reserve = remainingAfter > 0 ? OVERFLOW_BADGE_WIDTH : 0;
    if (shown.length > 0 && used + 4 + width + reserve > available) break;
    shown.push(group);
    used += (shown.length > 1 ? 4 : 0) + width;
  }
  return shown;
}



function BranchPrBadge({
  pr,
  onOpen,
}: {
  pr: PullRequestInfo;
  onOpen: (pr: PullRequestInfo) => void;
}) {
  return (
    <button
      type="button"
      className="inline-flex shrink-0 items-center gap-0.5 rounded border border-border-subtle bg-surface/80 px-1 text-[10px] font-medium tabular-nums text-info hover:bg-surface-overlay"
      aria-label={`Open pull request #${pr.number}`}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onOpen(pr);
      }}
    >
      <GitPullRequest className="size-2.5 shrink-0" />
      #{pr.number}
    </button>
  );
}

function RefChip({
  group,
  color,
  head,
  worktree,
  separated,
  pullRequest,
  draggingBranch,
  dropTargetBranch,
  onCheckoutRef,
  onRefMenu,
  onResetToRemote,
  onPullRequestOpen,
  onBranchDragStart,
  onBranchDragEnd,
  onBranchDragOver,
  onBranchDragLeave,
  onBranchDrop,
}: {
  group: RefGroup;
  color: number;
  head: boolean;
  worktree?: GraphWorktreeBadge;
  separated: boolean;
  pullRequest?: PullRequestInfo;
  draggingBranch?: string | null;
  dropTargetBranch?: string | null;
  onCheckoutRef: (ref: RefInfo) => void;
  onRefMenu: (event: React.MouseEvent, ref: RefInfo) => void;
  onResetToRemote: (ref: RefInfo) => void;
  onPullRequestOpen?: (pr: PullRequestInfo) => void;
  onBranchDragStart?: (branch: string, event: React.DragEvent) => void;
  onBranchDragEnd?: () => void;
  onBranchDragOver?: (branch: string, event: React.DragEvent) => void;
  onBranchDragLeave?: (branch: string) => void;
  onBranchDrop?: (branch: string, event: React.DragEvent) => void;
}) {
  const dirtyCount =
    !head && worktree && !worktree.isMissing && (worktree.changedFileCount ?? 0) > 0
      ? worktree.changedFileCount
      : null;
  const dirtySummary = !head && worktree ? worktreeDirtySummary(worktree) : null;
  const worktreeDetail = !worktree
    ? ''
    : dirtySummary
      ? ` · ${dirtySummary}`
      : ` · in worktree ${worktree.displayName}`;
  const draggableBranch = group.local && Boolean(onBranchDragStart);
  const isDragging = group.local && draggingBranch === group.label;
  const isDropTarget = group.local && dropTargetBranch === group.label;
  return (
    <Badge
      tone={group.stash ? 'neutral' : group.tag || group.detachedHead ? 'primary' : group.local ? 'success' : 'info'}
      head={head}
      dashed={group.stash}
      draggable={draggableBranch}
      data-branch-chip={group.local ? group.label : undefined}
      data-drop-target={isDropTarget ? 'true' : undefined}
      style={
        head || group.tag || group.stash || group.detachedHead
          ? undefined
          : { color: laneColor(color), borderColor: laneTint(color, 0.45), backgroundColor: laneTint(color, 0.15) }
      }
      className={cn(
        'min-w-0 shrink whitespace-nowrap',
        !group.tag && !group.stash &&
          (draggableBranch
            ? 'cursor-grab active:cursor-grabbing hover:z-20 hover:shrink-0 hover:!bg-surface-overlay hover:shadow-soft'
            : 'cursor-pointer hover:z-20 hover:shrink-0 hover:!bg-surface-overlay hover:shadow-soft'),
        group.stash && 'max-w-[11rem] cursor-pointer hover:!bg-surface-overlay',
        head && 'shadow-soft hover:!bg-success',
        isDragging && 'opacity-40',
        isDropTarget && 'z-20 !bg-primary/15 ring-2 ring-primary/70',
      )}
      title={
        group.stash
          ? `${group.label}\nStash — click the row to see its files, right-click to apply, pop or drop`
          : group.tag || group.detachedHead
          ? group.detachedHead
            ? 'HEAD is detached at this commit'
            : group.label
          : separated
            ? `${group.primary.shorthand} — double-click to reset ${group.label} to it, right-click for actions`
            : `${group.label}${group.local ? ' · local' : ''}${group.remote ? ' · origin' : ''}${worktreeDetail} — ${worktree ? 'double-click to switch to that worktree' : group.local ? 'double-click to checkout, drag onto another branch to merge or rebase' : `double-click to check out ${group.label} from it (fast-forwards the local branch when it is behind)`}, right-click for actions`
      }
      onDragStart={(e) => {
        if (!draggableBranch) return;
        e.stopPropagation();
        onBranchDragStart?.(group.label, e);
      }}
      onDragEnd={(e) => {
        if (!draggableBranch) return;
        e.stopPropagation();
        onBranchDragEnd?.();
      }}
      onDragOver={(e) => {
        if (!group.local) return;
        onBranchDragOver?.(group.label, e);
      }}
      onDragLeave={() => {
        if (!group.local) return;
        onBranchDragLeave?.(group.label);
      }}
      onDrop={(e) => {
        if (!group.local) return;
        e.stopPropagation();
        onBranchDrop?.(group.label, e);
      }}
      onDoubleClick={(e) => {
        if (group.tag || group.detachedHead || group.stash) return;
        e.stopPropagation();
        if (separated) onResetToRemote(group.primary);
        else onCheckoutRef(group.primary);
      }}
      onContextMenu={(e) => {
        if (group.detachedHead) return;
        e.preventDefault();
        e.stopPropagation();
        onRefMenu(e, group.primary);
      }}
    >
      {head && <Check className="size-2.5 shrink-0" />}
      {group.tag && <TagIcon className="size-2.5 shrink-0" />}
      {group.stash && <Archive className="size-2.5 shrink-0" />}
      <span className="truncate">{group.label}</span>
      {group.local && !worktree && <Monitor className="size-2.5 shrink-0" />}
      {worktree && <FolderTree className="size-2.5 shrink-0" />}
      {dirtyCount !== null && (
        <span
          data-worktree-dirty-count={dirtyCount}
          className="inline-flex shrink-0 items-center gap-0.5 font-mono text-[10px] font-semibold leading-none text-warning"
        >
          <span className="size-1.5 rounded-full bg-warning" aria-hidden />
          <span aria-hidden>{dirtyCount}</span>
          {dirtySummary && <span className="sr-only">{dirtySummary}</span>}
        </span>
      )}
      {group.remote && <Cloud className="size-2.5 shrink-0" />}
      {pullRequest && onPullRequestOpen && (
        <BranchPrBadge pr={pullRequest} onOpen={onPullRequestOpen} />
      )}
    </Badge>
  );
}

const stopRowGestures = {
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
  onDoubleClick: (e: React.MouseEvent) => e.stopPropagation(),
  onContextMenu: (e: React.MouseEvent) => e.stopPropagation(),
};

function RefCell({
  refs,
  isHead,
  color,
  width,
  headBranch = null,
  worktrees,
  resettableBranches,
  prByBranch,
  draggingBranch,
  dropTargetBranch,
  onCheckoutRef,
  onRefMenu,
  onResetToRemote,
  onPullRequestOpen,
  onBranchDragStart,
  onBranchDragEnd,
  onBranchDragOver,
  onBranchDragLeave,
  onBranchDrop,
}: {
  refs: RefInfo[];
  isHead: boolean;
  headBranch?: string | null;
  color: number;
  width: number;
  worktrees?: ReadonlyMap<string, GraphWorktreeBadge>;
  resettableBranches?: ReadonlySet<string>;
  prByBranch?: ReadonlyMap<string, PullRequestInfo>;
  draggingBranch?: string | null;
  dropTargetBranch?: string | null;
  onCheckoutRef: (ref: RefInfo) => void;
  onRefMenu: (event: React.MouseEvent, ref: RefInfo) => void;
  onResetToRemote: (ref: RefInfo) => void;
  onPullRequestOpen?: (pr: PullRequestInfo) => void;
  onBranchDragStart?: (branch: string, event: React.DragEvent) => void;
  onBranchDragEnd?: () => void;
  onBranchDragOver?: (branch: string, event: React.DragEvent) => void;
  onBranchDragLeave?: (branch: string) => void;
  onBranchDrop?: (branch: string, event: React.DragEvent) => void;
}) {
  const [more, setMore] = useState(false);
  const groups = groupRefs(refs, headBranch);
  const shown = fitGroups(groups, width - 8, isHead, worktrees);
  const hidden = groups.slice(shown.length);
  const headOf = (list: RefGroup[]) => {
    let marked = false;
    return list.map((group) => {
      const head =
        group.detachedHead ||
        (isHead && group.local && (headBranch ? group.label === headBranch : !marked));
      if (head) marked = true;
      return head;
    });
  };
  const chip = (group: RefGroup, head: boolean) => (
    <RefChip
      key={group.primary.name}
      group={group}
      color={color}
      head={head}
      worktree={group.local ? worktrees?.get(group.label) : undefined}
      separated={group.remote && !group.local && (resettableBranches?.has(group.label) ?? false)}
      pullRequest={
        group.local || group.remote ? prByBranch?.get(group.label) ?? prByBranch?.get(group.primary.shorthand) : undefined
      }
      draggingBranch={draggingBranch}
      dropTargetBranch={dropTargetBranch}
      onCheckoutRef={onCheckoutRef}
      onRefMenu={onRefMenu}
      onResetToRemote={onResetToRemote}
      onPullRequestOpen={onPullRequestOpen}
      onBranchDragStart={onBranchDragStart}
      onBranchDragEnd={onBranchDragEnd}
      onBranchDragOver={onBranchDragOver}
      onBranchDragLeave={onBranchDragLeave}
      onBranchDrop={onBranchDrop}
    />
  );
  const shownHeads = headOf(shown);
  const cell = (
    <span className="-mr-2 flex h-full shrink-0 items-center gap-1" style={{ width }}>
      {shown.map((group, i) => chip(group, shownHeads[i]))}
      {hidden.length > 0 && (
        <Badge
          role="button"
          aria-label={`${hidden.length} more ${hidden.length === 1 ? 'ref' : 'refs'}`}
          aria-expanded={more}
          className="shrink-0 cursor-pointer hover:!bg-surface-overlay"
          title={hidden.map((g) => g.label).join(', ')}
          onDragOver={() => {
            if (hidden.some((g) => g.local)) setMore(true);
          }}
          onClick={(e) => {
            e.stopPropagation();
            setMore(true);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setMore(true);
          }}
        >
          +{hidden.length}
        </Badge>
      )}
      {groups.length > 0 && (
        <span
          className="h-px min-w-1 flex-1"
          style={{ background: laneColor(color), opacity: 0.45 }}
        />
      )}
    </span>
  );
  if (hidden.length === 0) return cell;
  const allHeads = headOf(groups);
  return (
    <HoverCard open={more} onOpenChange={setMore} openDelay={200} closeDelay={150}>
      <HoverCardTrigger asChild>{cell}</HoverCardTrigger>
      <HoverCardContent
        side="bottom"
        align="start"
        sideOffset={REF_STACK_SIDE_OFFSET}
        alignOffset={REF_STACK_ALIGN_OFFSET}
        data-more-refs
        className="flex flex-col items-start gap-1 p-1"
        {...stopRowGestures}
      >
        {groups.map((group, i) => chip(group, allHeads[i]))}
      </HoverCardContent>
    </HoverCard>
  );
}

interface Props {
  commit: CommitInfo;
  row: GraphRowData;
  gutterWidth: number;
  contentWidth?: number;
  selected: boolean;
  laneWidth?: number;
  columns?: GraphColumns;
  refWidth?: number;
  authorWidth?: number;
  showTail?: boolean;
  headBranch?: string | null;
  worktrees?: ReadonlyMap<string, GraphWorktreeBadge>;
  resettableBranches?: ReadonlySet<string>;
  prByBranch?: ReadonlyMap<string, PullRequestInfo>;
  bisectMark?: 'bad' | 'good' | 'current' | 'result' | null;
  draggingBranch?: string | null;
  dropTargetBranch?: string | null;
  onPullRequestOpen?: (pr: PullRequestInfo) => void;
  onSelect: (oid: string, event: React.MouseEvent) => void;
  onContextMenu: (event: React.MouseEvent, commit: CommitInfo) => void;
  onCheckoutRef: (ref: RefInfo) => void;
  onRefMenu: (event: React.MouseEvent, ref: RefInfo, commit: CommitInfo) => void;
  onResetToRemote: (ref: RefInfo, commit: CommitInfo) => void;
  onBranchDragStart?: (branch: string, event: React.DragEvent) => void;
  onBranchDragEnd?: () => void;
  onBranchDragOver?: (branch: string, event: React.DragEvent) => void;
  onBranchDragLeave?: (branch: string) => void;
  onBranchDrop?: (branch: string, event: React.DragEvent) => void;
}

export const CommitRow = memo(function CommitRow({
  commit,
  row,
  gutterWidth,
  contentWidth,
  selected,
  laneWidth = LANE_WIDTH,
  columns = DEFAULT_GRAPH_COLUMNS,
  refWidth = REF_COL_WIDTH,
  authorWidth = AUTHOR_COL_WIDTH,
  showTail = true,
  headBranch = null,
  worktrees,
  resettableBranches,
  prByBranch,
  bisectMark = null,
  draggingBranch = null,
  dropTargetBranch = null,
  onPullRequestOpen,
  onSelect,
  onContextMenu,
  onCheckoutRef,
  onRefMenu,
  onResetToRemote,
  onBranchDragStart,
  onBranchDragEnd,
  onBranchDragOver,
  onBranchDragLeave,
  onBranchDrop,
}: Props) {
  const isMergeCommit = commit.parents.length > 1;
  const isStash = commit.refs.some((ref) => ref.kind === 'stash');
  const refCell = columns.refs ? (
    <RefCell
      refs={commit.refs}
      isHead={commit.isHead}
      headBranch={headBranch}
      color={row.node.color}
      width={refWidth}
      worktrees={worktrees}
      resettableBranches={resettableBranches}
      prByBranch={prByBranch}
      draggingBranch={draggingBranch}
      dropTargetBranch={dropTargetBranch}
      onCheckoutRef={onCheckoutRef}
      onRefMenu={(e, ref) => onRefMenu(e, ref, commit)}
      onResetToRemote={(ref) => onResetToRemote(ref, commit)}
      onPullRequestOpen={onPullRequestOpen}
      onBranchDragStart={onBranchDragStart}
      onBranchDragEnd={onBranchDragEnd}
      onBranchDragOver={onBranchDragOver}
      onBranchDragLeave={onBranchDragLeave}
      onBranchDrop={onBranchDrop}
    />
  ) : null;
  return (
    <div
      role="row"
      aria-selected={selected}
      className={cn(
        'flex h-8 cursor-pointer select-none items-center gap-2 pr-4 text-sm transition-colors',
        columns.refs ? 'pl-1' : 'pl-4',
        selected
          ? 'bg-primary/10 shadow-[inset_3px_0_0_hsl(var(--primary))]'
          : bisectMark === 'result'
            ? 'bg-danger/10 shadow-[inset_3px_0_0_hsl(var(--danger))] hover:bg-danger/15'
            : bisectMark === 'bad'
              ? 'shadow-[inset_3px_0_0_hsl(var(--danger)/0.55)] hover:bg-surface-raised/60'
              : bisectMark === 'good'
                ? 'shadow-[inset_3px_0_0_hsl(var(--success)/0.55)] hover:bg-surface-raised/60'
                : bisectMark === 'current'
                  ? 'shadow-[inset_3px_0_0_hsl(var(--info)/0.6)] hover:bg-surface-raised/60'
                  : 'hover:bg-surface-raised/60',
        commit.isHead && 'font-medium',
      )}
      onClick={(e) => onSelect(commit.oid, e)}
      onContextMenu={(e) => onContextMenu(e, commit)}
    >
      {refCell}
      <GraphGutter
        row={row}
        width={gutterWidth}
        contentWidth={contentWidth ?? gutterWidth}
        laneWidth={laneWidth}
        author={commit.author}
        oid={commit.oid}
        hasRefs={columns.refs && commit.refs.length > 0}
        isStash={isStash}
        showTail={showTail}
      />
      {commit.isHead && commit.refs.length === 0 && <Badge tone="primary">HEAD</Badge>}
      {bisectMark === 'result' && <Badge tone="danger">First bad</Badge>}
      {bisectMark === 'bad' && <Badge tone="danger">Bad</Badge>}
      {bisectMark === 'good' && <Badge tone="success">Good</Badge>}
      {bisectMark === 'current' && <Badge tone="info">Testing</Badge>}
      {columns.message ? (
        <>
          {isMergeCommit && <GitMerge className="size-3.5 shrink-0 text-faint" />}
          {commit.hasSignature && !isMergeCommit && (
            <Shield className="size-3 shrink-0 text-info/80" aria-label="Signed commit" />
          )}
          <span className={cn('min-w-0 flex-1 truncate', isMergeCommit && !selected && 'text-muted')}>
            {commit.summary || <span className="text-faint">(no message)</span>}
          </span>
        </>
      ) : null}
      {columns.author && (
        <span
          className="shrink-0 truncate text-[11px] text-muted"
          style={{ width: authorWidth }}
          title={`${commit.author.name} <${commit.author.email}>`}
        >
          {commit.author.name}
        </span>
      )}
      {columns.hash && (
      <button
        type="button"
        className={cn(
          'w-14 shrink-0 rounded px-0.5 font-mono text-[11px] text-faint hover:bg-surface-raised hover:text-foreground',
          columns.message ? 'text-right' : 'text-left',
        )}
        title="Copy full hash"
        onClick={(e) => {
          e.stopPropagation();
          void navigator.clipboard.writeText(commit.oid);
          toast.success('Commit hash copied');
        }}
      >
        {commit.shortOid.slice(0, 7)}
      </button>
      )}
      {columns.date && (
      <span
        className={cn(
          'w-[4.5rem] shrink-0 whitespace-nowrap text-[11px] text-faint',
          columns.message ? 'text-right' : 'text-left',
        )}
        title={formatDate(commit.author.time)}
      >
        {timeAgo(commit.author.time)}
      </span>
      )}
      {!columns.message && <span className="min-w-0 flex-1" />}
    </div>
  );
});
