import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { toast } from 'sonner';
import { ChevronRight, FileDiff, FolderTree, GitBranch, History } from 'lucide-react';
import { Button, Checkbox, cn } from '@darkmagicstudios/design-system';
import { worktreeGroupHueFor, worktreeLogoFilter } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { confirmGuarded } from '@/components/confirm';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { MiniCommitGraph } from '@/features/graph/MiniCommitGraph';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { killTerminalSession } from '@/features/terminal/sessions';
import { useAgents } from './store';
import {
  GIT_SUBSECTIONS,
  gitSectionWeight,
  gitSubSectionMeta,
  isSectionOpen,
  resizeAdjacent,
  type GitSubSection,
} from './sidebarLayout';
import { useWorkingStat } from './useWorkingStat';
import { openPathGraph } from './openRowTarget';
import { AgentsSidebarWorkingChanges } from './AgentsSidebarWorkingChanges';
import type { WorktreeListState } from './agentsInventory';

export function AgentsSidebarGit({
  repoPath,
  version,
  lists,
  onSelectPath,
  onWorktreesChanged,
}: {
  repoPath: string | null;
  version: number;
  lists: Record<string, WorktreeListState>;
  onSelectPath: (path: string) => void;
  onWorktreesChanged?: (path: string) => void;
}) {
  const logos = useProjects((s) => s.logos);
  const repoTabs = useUi((s) => s.repoTabs);
  const worktreeMainPaths = useUi((s) => s.worktreeMainPaths);
  const mainPath = repoPath ? (worktreeMainPaths[repoPath] ?? repoPath) : null;
  const list = mainPath ? lists[mainPath] : undefined;
  const worktrees = Array.isArray(list) ? list : [];
  const openPaths = new Set(repoTabs);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState(false);
  const gitSections = useAgents((s) => s.gitSections);
  const gitSectionHeights = useAgents((s) => s.gitSectionHeights);
  const setGitSection = useAgents((s) => s.setGitSection);
  const setGitSectionHeights = useAgents((s) => s.setGitSectionHeights);
  const resetGitSectionHeights = useAgents((s) => s.resetGitSectionHeights);
  const gitNodes = useRef(new Map<GitSubSection, HTMLDivElement>());
  const changedFileCount = useWorkingStat(repoPath).stat?.files.length;

  const visibleGitSections = GIT_SUBSECTIONS.filter(
    (meta) => meta.id !== 'worktrees' || worktrees.length > 1,
  );
  const openGitSections = visibleGitSections.filter((meta) => isSectionOpen(gitSections, meta.id));

  const startGitDrag = (upperId: GitSubSection, lowerId: GitSubSection, e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    const startY = e.clientY;
    const ids = openGitSections.map((m) => m.id);
    const sizes = ids.map(
      (id) =>
        gitNodes.current.get(id)?.getBoundingClientRect().height ??
        gitSectionWeight(gitSubSectionMeta(id), gitSectionHeights),
    );
    const mins = openGitSections.map((m) => m.minHeight);
    const index = ids.indexOf(upperId);
    if (index < 0 || ids[index + 1] !== lowerId) return;
    const onMove = (ev: globalThis.PointerEvent) => {
      const next = resizeAdjacent(sizes, index, ev.clientY - startY, mins);
      setGitSectionHeights(Object.fromEntries(ids.map((id, i) => [id, next[i]])));
    };
    const onEnd = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onEnd);
      target.removeEventListener('pointercancel', onEnd);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onEnd);
    target.addEventListener('pointercancel', onEnd);
  };

  const gitSubsectionHeader = (id: GitSubSection, icon: ReactNode, count?: number) => {
    const open = isSectionOpen(gitSections, id);
    return (
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setGitSection(id, !open)}
        className="flex w-full shrink-0 items-center gap-1.5 px-3 py-1.5 text-left hover:bg-surface-raised/60"
      >
        <ChevronRight
          className={cn('size-3.5 shrink-0 text-faint transition-transform duration-150', open && 'rotate-90')}
        />
        {icon}
        <span className="truncate text-[10px] font-semibold uppercase tracking-wide text-faint">
          {gitSubSectionMeta(id).title}
        </span>
        {count !== undefined && count > 0 && (
          <span className="rounded-sm bg-surface-raised px-1.5 font-mono text-[10px] text-faint">{count}</span>
        )}
      </button>
    );
  };

  const gitSubsectionStyle = (id: GitSubSection): CSSProperties | undefined => {
    if (!isSectionOpen(gitSections, id)) return undefined;
    const meta = gitSubSectionMeta(id);
    return { flex: `${gitSectionWeight(meta, gitSectionHeights)} 1 0px`, minHeight: meta.minHeight };
  };

  const gitDivider = (upperId: GitSubSection, lowerId: GitSubSection) => (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label={`Resize ${gitSubSectionMeta(upperId).title} and ${gitSubSectionMeta(lowerId).title}`}
      title="Drag to resize · double-click to reset"
      className="group relative z-10 my-px flex h-1.5 shrink-0 cursor-row-resize touch-none items-center justify-center"
      onPointerDown={(e) => startGitDrag(upperId, lowerId, e)}
      onDoubleClick={resetGitSectionHeights}
    >
      <span className="h-px w-full bg-border-subtle transition-colors group-hover:bg-primary/60 group-active:bg-primary" />
      <span className="pointer-events-none absolute flex items-center gap-[2px] rounded-full border border-border-subtle bg-surface px-1.5 py-0.5 opacity-0 shadow-soft transition-opacity group-hover:opacity-100 group-active:opacity-100">
        <span className="size-0.5 rounded-full bg-faint" />
        <span className="size-0.5 rounded-full bg-faint" />
        <span className="size-0.5 rounded-full bg-faint" />
      </span>
    </div>
  );

  const toggleSelected = (path: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const removable = worktrees.filter((w) => selected.has(w.path) && !w.isMain && !w.isMissing);
  const forgettable = worktrees.filter((w) => selected.has(w.path) && w.isMissing);

  const cleanupRemovedWorktree = (path: string) => {
    useUi.getState().closeRepoTab(path);
    killTerminalSession(path);
    useAgents.getState().closeAllForRepo(path);
  };

  const removeSelected = async () => {
    if (!mainPath || removing) return;
    const targets = removable;
    if (targets.length === 0) return;
    const dirtyCount = targets.filter((w) => w.isDirty === true).length;
    const ok = await confirmGuarded(
      {
        title: `Remove ${targets.length} worktree${targets.length === 1 ? '' : 's'}?`,
        description:
          dirtyCount > 0
            ? `${dirtyCount} of the folders have uncommitted changes. Removing them deletes the folders and everything in them. Branches and commits stay in the repository.`
            : 'The folders are deleted. Branches and commits stay in the repository.',
        path:
          targets.slice(0, 8).map((w) => w.displayName).join(', ') +
          (targets.length > 8 ? `, +${targets.length - 8} more` : ''),
        confirmLabel: dirtyCount > 0 ? 'Delete changes and remove' : `Remove ${targets.length} worktrees`,
        destructive: true,
      },
      {
        confirmEnabled: () => useSettings.getState().confirmRemoveWorktree,
        onDismiss: () => useSettings.getState().setConfirmRemoveWorktree(false),
      },
    );
    if (!ok) return;
    setRemoving(true);
    let removed = 0;
    const failed: string[] = [];
    for (const wt of targets) {
      try {
        await ipc.worktreeRemove(mainPath, wt.name, wt.isDirty === true);
        cleanupRemovedWorktree(wt.path);
        removed += 1;
      } catch {
        failed.push(wt.displayName);
      }
    }
    setRemoving(false);
    setSelected(new Set());
    if (removed > 0) {
      toast.success(`Removed ${removed} worktree${removed === 1 ? '' : 's'}`);
      onWorktreesChanged?.(mainPath);
    }
    for (const name of failed) toast.error(`Could not remove ${name}`);
  };

  const forgetSelected = async () => {
    if (!mainPath || removing) return;
    const targets = forgettable;
    if (targets.length === 0) return;
    setRemoving(true);
    let removed = 0;
    for (const wt of targets) {
      try {
        await ipc.worktreeRemove(mainPath, wt.name, false);
        cleanupRemovedWorktree(wt.path);
        removed += 1;
      } catch {
        toast.error(`Could not forget ${wt.displayName}`);
      }
    }
    setRemoving(false);
    setSelected(new Set());
    if (removed > 0) {
      toast.success(`Forgot ${removed} missing worktree${removed === 1 ? '' : 's'}`);
      onWorktreesChanged?.(mainPath);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {worktrees.length > 1 && (
        <div
          role="region"
          aria-label={gitSubSectionMeta('worktrees').title}
          className={cn('flex min-h-0 flex-col overflow-hidden', !isSectionOpen(gitSections, 'worktrees') && 'shrink-0')}
          style={gitSubsectionStyle('worktrees')}
          ref={(el) => {
            if (el) gitNodes.current.set('worktrees', el);
            else gitNodes.current.delete('worktrees');
          }}
        >
          {gitSubsectionHeader('worktrees', <FolderTree className="size-3.5 shrink-0 text-faint" />, worktrees.length)}
          {isSectionOpen(gitSections, 'worktrees') && (
            <>
          <ul className="min-h-0 flex-1 overflow-y-auto pb-1">
            {worktrees.map((worktree) => {
              const sel = worktree.path === repoPath;
              const isSelected = selected.has(worktree.path);
              const open = openPaths.has(worktree.path);
              const logo =
                logoFromMap(logos, worktree.path) ??
                (mainPath ? logoFromMap(logos, mainPath) : undefined);
              const filter = worktree.isMain
                ? undefined
                : worktreeLogoFilter(worktreeGroupHueFor(worktree.path, mainPath));
              return (
                <li key={worktree.path} className="px-1">
                  <button
                    type="button"
                    title={`${worktree.path}${open ? ' · open' : ''}`}
                    onClick={(e) => {
                      if ((e.metaKey || e.ctrlKey) && !worktree.isMain) {
                        toggleSelected(worktree.path);
                        return;
                      }
                      onSelectPath(worktree.path);
                    }}
                    onDoubleClick={() => openPathGraph(worktree.path)}
                    className={cn(
                      'group/wt flex h-6 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-[11px] transition-colors',
                      isSelected
                        ? 'bg-primary/15 text-foreground'
                        : sel
                          ? 'bg-primary/15 text-foreground'
                          : 'text-muted hover:bg-surface-raised/60',
                    )}
                  >
                    <span className="relative flex size-4 shrink-0 items-center justify-center">
                      <span
                        className={cn(
                          'absolute inset-0 flex items-center justify-center',
                          isSelected && 'opacity-0',
                        )}
                      >
                        {logo ? (
                          <img
                            src={logo}
                            alt=""
                            className="size-4 shrink-0 rounded-sm object-cover"
                            style={filter ? { filter } : undefined}
                          />
                        ) : worktree.isMain ? (
                          <GitBranch className="size-3 shrink-0 text-faint" />
                        ) : (
                          <FolderTree className="size-3 shrink-0 text-faint" />
                        )}
                      </span>
                      <span
                        className={cn(
                          'absolute inset-0 items-center justify-center',
                          isSelected ? 'flex' : 'hidden group-hover/wt:flex',
                        )}
                      >
                        <Checkbox
                          className="size-3"
                          checked={isSelected}
                          aria-label={`Select ${worktree.displayName}`}
                          onCheckedChange={() => toggleSelected(worktree.path)}
                        />
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {worktree.displayName}
                    </span>
                    {worktree.branch && (
                      <span className="max-w-20 shrink-[999] truncate font-mono text-[10px] text-faint">
                        {worktree.branch}
                      </span>
                    )}
                    {open && <span className="size-1.5 shrink-0 rounded-full bg-primary" title="Open in a tab" />}
                  </button>
                </li>
              );
            })}
          </ul>
          {selected.size > 0 && (
            <div className="mx-1 mb-1 flex items-center gap-1 rounded-md border border-border-subtle bg-surface-raised px-2 py-1">
              <span className="min-w-0 flex-1 truncate text-[10px] text-muted">
                {selected.size} selected
                {selected.size - removable.length - forgettable.length > 0 && ' · main stays'}
              </span>
              {forgettable.length > 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  disabled={removing}
                  onClick={() => void forgetSelected()}
                >
                  Forget
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => setSelected(new Set())}
              >
                Clear
              </Button>
              <Button
                variant="danger"
                size="sm"
                className="h-6 px-2 text-[11px]"
                disabled={removable.length === 0 || removing}
                onClick={() => void removeSelected()}
              >
                {removing ? 'Removing…' : `Remove ${removable.length}`}
              </Button>
            </div>
          )}
            </>
          )}
        </div>
      )}
      {worktrees.length > 1 &&
        isSectionOpen(gitSections, 'worktrees') &&
        isSectionOpen(gitSections, 'history') &&
        gitDivider('worktrees', 'history')}
      <div
        role="region"
        aria-label={gitSubSectionMeta('history').title}
        className={cn('flex min-h-0 flex-col overflow-hidden', !isSectionOpen(gitSections, 'history') && 'shrink-0')}
        style={gitSubsectionStyle('history')}
        ref={(el) => {
          if (el) gitNodes.current.set('history', el);
          else gitNodes.current.delete('history');
        }}
      >
        {gitSubsectionHeader('history', <History className="size-3.5 shrink-0 text-faint" />)}
        {isSectionOpen(gitSections, 'history') && (
          <MiniCommitGraph
            hideHeader
            repoPath={repoPath}
            version={version}
            className="min-h-0 flex-1"
            onOpenCommit={() => repoPath && openPathGraph(repoPath)}
          />
        )}
      </div>
      {isSectionOpen(gitSections, 'history') &&
        isSectionOpen(gitSections, 'workingChanges') &&
        gitDivider('history', 'workingChanges')}
      <div
        role="region"
        aria-label={gitSubSectionMeta('workingChanges').title}
        className={cn(
          'flex min-h-0 flex-col overflow-hidden',
          !isSectionOpen(gitSections, 'workingChanges') && 'shrink-0',
        )}
        style={gitSubsectionStyle('workingChanges')}
        ref={(el) => {
          if (el) gitNodes.current.set('workingChanges', el);
          else gitNodes.current.delete('workingChanges');
        }}
      >
        {gitSubsectionHeader(
          'workingChanges',
          <FileDiff className="size-3.5 shrink-0 text-faint" />,
          changedFileCount,
        )}
        {isSectionOpen(gitSections, 'workingChanges') && (
          <div className="min-h-0 flex-1">
            <AgentsSidebarWorkingChanges repoPath={repoPath} />
          </div>
        )}
      </div>
      {openGitSections.length === 0 && <div className="min-h-0 flex-1" />}
    </div>
  );
}
