import { failToast } from '@/shared/copy';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, ChevronLeft, ChevronRight, GitMerge, X } from 'lucide-react';
import { imageMimeFor, type RepoState } from '@darkmagicstudios/core';
import { Badge, Button, Hint, Kbd, Spinner, cn } from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { continueSequencerAfterConflicts } from '@/features/conflicts/continueSequencer';
import { toastOutcome } from '@/shared/toastOutcome';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { basename, dirname, modKey } from '@/shared/utils';
import { toast } from 'sonner';

type Side = 'current' | 'incoming';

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

export interface ImageConflictData {
  currentImage: string | null;
  incomingImage: string | null;
  baseImage: string | null;
}

export function ImageConflictResolver({
  file,
  data,
  onResolved,
}: {
  file: string;
  data: ImageConflictData;
  onResolved: () => Promise<void>;
}) {
  const repo = useRepo((s) => s.repo);
  const conflicts = useRepo((s) => s.conflicts);
  const openConflict = useUi((s) => s.openConflict);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [pick, setPick] = useState<Side | null>(null);
  const [saving, setSaving] = useState(false);

  const path = repo?.path ?? '';
  const repoState = repo?.state;
  const mime = imageMimeFor(file) ?? 'application/octet-stream';
  const fileIndex = conflicts.indexOf(file);

  useEffect(() => {
    overlayRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    setPick(null);
  }, [file, data.currentImage, data.incomingImage]);

  const pickedBase64 = pick === 'current' ? data.currentImage : pick === 'incoming' ? data.incomingImage : null;
  const canSave = pick !== null && pickedBase64 !== null;

  const switchFile = (delta: number) => {
    if (conflicts.length <= 1 || fileIndex < 0) return;
    const next = (fileIndex + delta + conflicts.length) % conflicts.length;
    openConflict(conflicts[next] ?? null);
  };

  const save = async () => {
    if (!canSave || saving || !pickedBase64) return;
    setSaving(true);
    try {
      const list = useRepo.getState().conflicts;
      const at = list.indexOf(file);
      const remaining = [...list.slice(at + 1), ...list.slice(0, Math.max(at, 0))].filter((f) => f !== file);
      await ipc.conflictResolve(path, file, '', pickedBase64);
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
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      void save();
    }
  };

  const renderPane = (side: Side, label: string, image: string | null) => {
    const selected = pick === side;
    const tone = side === 'current' ? 'info' : 'success';
    const disabled = !image;
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => image && setPick(side)}
        className={cn(
          'flex min-h-0 flex-1 flex-col rounded-lg border-2 bg-surface p-4 text-left transition-colors',
          disabled && 'cursor-not-allowed opacity-40',
          selected
            ? side === 'current'
              ? 'border-info ring-2 ring-info/30'
              : 'border-success ring-2 ring-success/30'
            : 'border-border-subtle hover:border-muted',
        )}
      >
        <div className="mb-3 flex shrink-0 items-center gap-2">
          <Badge tone={tone}>{label}</Badge>
          <span className="text-xs text-muted">{sideHint(repoState, side)}</span>
          {selected && (
            <span className="ml-auto flex items-center gap-1 text-xs font-medium text-success">
              <Check className="size-3.5" />
              Selected
            </span>
          )}
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
          {image ? (
            <img
              src={`data:${mime};base64,${image}`}
              alt={`${label} version`}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <p className="text-sm text-faint">Version not available</p>
          )}
        </div>
      </button>
    );
  };

  return (
    <motion.div
      ref={overlayRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 flex flex-col bg-background outline-none"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      role="dialog"
      aria-modal="true"
      aria-label={`Resolve image conflict in ${file}`}
      onKeyDown={onKeyDown}
    >
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-border-subtle bg-surface px-4">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-danger/15 text-danger">
          <GitMerge className="size-4" />
        </span>
        <div className="min-w-0 leading-tight">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-faint">Resolve image conflict</p>
          <p className="flex min-w-0 items-baseline gap-1.5 text-sm">
            <span className="max-w-full shrink-0 truncate font-semibold text-foreground">{basename(file)}</span>
            {dirname(file) && <span className="min-w-0 truncate font-mono text-[11px] text-faint">{dirname(file)}</span>}
          </p>
        </div>
        {conflicts.length > 1 && fileIndex >= 0 && (
          <span className="flex shrink-0 items-center gap-0.5 rounded-md border border-border-subtle bg-surface-raised/60 px-1">
            <Hint label="Previous conflicted file">
              <Button variant="ghost" size="icon-sm" className="h-5 w-5" aria-label="Previous file" onClick={() => switchFile(-1)}>
                <ChevronLeft className="size-3.5" />
              </Button>
            </Hint>
            <span className="whitespace-nowrap px-1 text-[10px] font-medium tabular-nums text-muted">
              File {fileIndex + 1} of {conflicts.length}
            </span>
            <Hint label="Next conflicted file">
              <Button variant="ghost" size="icon-sm" className="h-5 w-5" aria-label="Next file" onClick={() => switchFile(1)}>
                <ChevronRight className="size-3.5" />
              </Button>
            </Hint>
          </span>
        )}
        <p className="hidden text-xs text-muted sm:block">
          {canSave ? 'Ready to mark resolved.' : 'Click the version you want to keep.'}
        </p>
        <div className="ml-auto flex items-center gap-2">
          <Hint
            label={
              canSave ? (
                <span className="flex items-center gap-1.5">
                  Keep the selected image and mark resolved <Kbd>{modKey()}⏎</Kbd>
                </span>
              ) : (
                'Choose A or B first'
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
          <Hint label="Close">
            <Button variant="ghost" size="icon" aria-label="Close" onClick={() => openConflict(null)}>
              <X />
            </Button>
          </Hint>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-4">
        <div className="flex min-h-0 flex-1 gap-4">
          {renderPane('current', 'A', data.currentImage)}
          {renderPane('incoming', 'B', data.incomingImage)}
        </div>
        {data.baseImage && (
          <details className="shrink-0 rounded-lg border border-border-subtle bg-surface-raised/40 px-4 py-2">
            <summary className="cursor-pointer text-xs font-medium text-muted">Common ancestor (optional reference)</summary>
            <div className="mt-3 flex justify-center">
              <img
                src={`data:${mime};base64,${data.baseImage}`}
                alt="Common ancestor"
                className="max-h-48 max-w-full object-contain"
              />
            </div>
          </details>
        )}
      </div>
    </motion.div>
  );
}
