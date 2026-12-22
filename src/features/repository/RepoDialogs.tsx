import { failToast } from '@/shared/copy';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Textarea,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc, type OpOutcome } from '@/core/ipc';
import { toastOutcome } from '@/shared/toastOutcome';
import { useRepo } from './store';
import { OpenRepoDialog } from './OpenRepoDialog';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import {
  useUi,
  type MergePickerDirection,
  type ResetPending,
  type StashBranchPreset,
  type StashRenamePreset,
} from '@/features/ui/store';
import { mergeDirtyAbort, runMergeSequence } from './mergeActions';
import { useUndo } from '@/features/history/undoStore';
import { useGraph } from '@/features/graph/store';
import { useSettings } from '@/features/settings/store';
import { basename, dirname } from '@/shared/utils';

const RESET_MODES: { value: ResetPending['mode']; label: string; copy: string }[] = [
  { value: 'soft', label: 'Soft', copy: 'Moves HEAD only, keeping the index and working tree as they are' },
  { value: 'mixed', label: 'Mixed', copy: 'Moves HEAD and resets the index, keeping the working tree as it is' },
  {
    value: 'hard',
    label: 'Hard',
    copy: 'Moves HEAD, index and working tree, discarding uncommitted work',
  },
];

export function RepoDialogs({ onDone }: { onDone: () => Promise<void> }) {
  const repo = useRepo((s) => s.repo);
  const { dialog, dialogContext: rawContext, closeDialog } = useUi();
  const setResetPending = useUi((s) => s.setResetPending);
  const dialogContext = typeof rawContext === 'string' ? rawContext : null;
  const path = repo?.path ?? '';
  const cherryPickRecordOrigin = useSettings((s) => s.cherryPickRecordOrigin);
  const setCherryPickRecordOrigin = useSettings((s) => s.setCherryPickRecordOrigin);
  const graphCommits = useGraph((s) => s.commits);
  const pickOids = useMemo(() => {
    if (dialog !== 'cherryPick' || !rawContext) return [];
    if (typeof rawContext === 'string') return [rawContext];
    return 'oids' in rawContext ? rawContext.oids : [];
  }, [dialog, rawContext]);
  const pickCommits = useMemo(
    () =>
      pickOids.map((oid) => ({
        oid,
        summary: graphCommits.find((c) => c.oid === oid)?.summary,
      })),
    [pickOids, graphCommits],
  );
  const cherryPickRef = useRef<HTMLButtonElement>(null);
  const stashPaths = useMemo(
    () =>
      dialog === 'createStash' && rawContext && typeof rawContext !== 'string' && 'paths' in rawContext
        ? rawContext.paths
        : [],
    [dialog, rawContext],
  );
  const stashBranchPreset = useMemo<StashBranchPreset | null>(
    () =>
      dialog === 'stashBranch' && rawContext && typeof rawContext !== 'string' && 'oid' in rawContext
        ? (rawContext as StashBranchPreset)
        : null,
    [dialog, rawContext],
  );
  const stashRenamePreset = useMemo<StashRenamePreset | null>(
    () =>
      dialog === 'stashRename' && rawContext && typeof rawContext !== 'string' && 'index' in rawContext
        ? (rawContext as StashRenamePreset)
        : null,
    [dialog, rawContext],
  );

  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [checkout, setCheckout] = useState(true);
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [keepIndex, setKeepIndex] = useState(false);
  const [resetMode, setResetMode] = useState<ResetPending['mode']>('mixed');
  const [mergeBranch, setMergeBranch] = useState('');
  const [mergeFilter, setMergeFilter] = useState('');
  const [alwaysMerge, setAlwaysMerge] = useState(true);
  const [squashMerge, setSquashMerge] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setName(dialog === 'rename' ? (dialogContext ?? '') : '');
    setMessage('');
    setCheckout(true);
    setIncludeUntracked(true);
    setKeepIndex(false);
    setResetMode('mixed');
    setMergeBranch('');
    setMergeFilter('');
    setAlwaysMerge(true);
    setBusy(false);
  }, [dialog, dialogContext]);

  useEffect(() => {
    if (stashRenamePreset) setMessage(stashRenamePreset.message);
  }, [stashRenamePreset]);

  const submit = async (label: string, op: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await op();
      toast.success(`${label} done`);
      closeDialog();
      await onDone();
    } catch (error) {
      failToast(`${label}`, error);
    } finally {
      setBusy(false);
    }
  };

  const submitCreateBranch = () => {
    if (!name.trim()) return;
    void submit('Create branch', () =>
      useUndo.getState().tracked({
        path,
        kind: 'branchCreate',
        label: `create branch ${name.trim()}`,
        extra: { branch: name.trim(), oid: dialogContext ?? (repo?.headOid ?? '') },
        action: () => ipc.createBranch(path, name.trim(), dialogContext, checkout),
      }),
    );
  };

  const submitCreateTag = () => {
    if (!name.trim()) return;
    void submit('Create tag', () =>
      ipc.tagCreate(path, name.trim(), dialogContext, message.trim() || null),
    );
  };

  const submitStash = () => {
    void submit('Stash', () =>
      ipc.stashCreate(
        path,
        message.trim() || null,
        stashPaths.length > 0 || includeUntracked,
        stashPaths,
        keepIndex,
      ),
    );
  };

  const submitStashBranch = () => {
    const preset = stashBranchPreset;
    if (!preset || !name.trim()) return;
    void submit('Create branch from stash', () =>
      (async () => {
        await ipc.createBranch(path, name.trim(), preset.oid, true);
        await ipc.stashApply(path, preset.index);
      })(),
    );
  };

  const submitStashRename = () => {
    const preset = stashRenamePreset;
    if (!preset || !message.trim()) return;
    void submit('Rename stash', () => ipc.stashRename(path, preset.index, message.trim()));
  };

  const submitCherryPick = () => {
    if (busy || pickOids.length === 0) return;
    const oids = pickOids;
    setBusy(true);
    void (async () => {
      try {
        const outcome = (await useUndo.getState().tracked({
          path,
          kind: 'cherryPick',
          label:
            oids.length === 1
              ? `Cherry-pick ${oids[0].slice(0, 8)}`
              : `Cherry-pick ${oids.length} commits`,
          action: () =>
            oids.length === 1
              ? ipc.cherryPick(path, oids[0], cherryPickRecordOrigin)
              : ipc.cherryPickMany(path, oids, cherryPickRecordOrigin),
          shouldRecord: (r) => (r as OpOutcome | undefined)?.status === 'ok',
        })) as OpOutcome | undefined;
        toastOutcome(outcome, 'Cherry-pick done');
        closeDialog();
        await onDone();
      } catch (error) {
        failToast('Cherry-pick', error);
      } finally {
        setBusy(false);
      }
    })();
  };

  const mergeDirection: MergePickerDirection =
    dialog === 'mergePicker' && rawContext && typeof rawContext !== 'string' && 'direction' in rawContext
      ? rawContext.direction
      : 'intoCurrent';
  const allBranches = useRepo((s) => s.branches);
  const headBranch = repo?.headBranch ?? '';
  const mergeLocals = useMemo(() => {
    const query = mergeFilter.trim().toLowerCase();
    return allBranches.filter(
      (branch) => !branch.isRemote && !branch.isHead && (!query || branch.name.toLowerCase().includes(query)),
    );
  }, [allBranches, mergeFilter]);

  const submitMerge = () => {
    if (busy || !mergeBranch) return;
    if (!headBranch) {
      toast.error('Merge needs a checked-out branch — HEAD is detached');
      return;
    }
    if (mergeDirection === 'intoTarget' && mergeDirtyAbort()) {
      toast.error('Working tree is not clean — stash or commit before merging into another branch');
      return;
    }
    const picked = mergeBranch;
    const source = mergeDirection === 'intoCurrent' ? picked : headBranch;
    const target = mergeDirection === 'intoCurrent' ? headBranch : picked;
    const noFf = alwaysMerge && !squashMerge;
    setBusy(true);
    closeDialog();
    void (async () => {
      try {
        if (await runMergeSequence(source, target, noFf, squashMerge)) await onDone();
      } finally {
        setBusy(false);
      }
    })();
  };

  const armReset = () => {
    const state = useRepo.getState().repo?.state ?? 'clean';
    if (state !== 'clean') {
      closeDialog();
      toast.error(
        `Reset is blocked while ${state} is in progress — resolve it from the state badge in the toolbar`,
      );
      return;
    }
    setResetPending({ mode: resetMode });
    closeDialog();
    toast.info(`Reset ${resetMode} armed — click a commit on the graph`);
  };

  const submitRename = () => {
    if (!name.trim() || name.trim() === dialogContext) return;
    void submit('Rename branch', () =>
      useUndo.getState().tracked({
        path,
        kind: 'branchRename',
        label: `rename ${dialogContext} → ${name.trim()}`,
        extra: { from: dialogContext ?? '', to: name.trim() },
        action: () => ipc.renameBranch(path, dialogContext ?? '', name.trim()),
      }),
    );
  };

  return (
    <>
      <Dialog open={dialog === 'createBranch'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create branch</DialogTitle>
            <DialogDescription>
              {dialogContext ? `From commit ${dialogContext.slice(0, 8)}` : 'From the current HEAD'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Input
              autoFocus
              placeholder="feature/my-branch"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitCreateBranch();
              }}
            />
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <Checkbox checked={checkout} onCheckedChange={(v) => setCheckout(v === true)} />
              Checkout after creating
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button disabled={busy || !name.trim()} onClick={submitCreateBranch}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'createTag'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create tag</DialogTitle>
            <DialogDescription>
              {dialogContext ? `At commit ${dialogContext.slice(0, 8)}` : 'At the current HEAD'} — add a message for an annotated tag.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Input
              autoFocus
              placeholder="v1.0.0"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitCreateTag();
              }}
            />
            <Textarea
              placeholder="Tag message (optional)"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button disabled={busy || !name.trim()} onClick={submitCreateTag}>
              Create
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'createStash'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{stashPaths.length > 0 ? 'Stash selected changes' : 'Stash changes'}</DialogTitle>
            <DialogDescription>
              {stashPaths.length === 1
                ? 'Only this file is stashed. Everything else stays in your working copy.'
                : stashPaths.length > 1
                  ? `Only these ${stashPaths.length} files are stashed. Everything else stays in your working copy.`
                  : 'Save your working changes and restore a clean tree.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            {stashPaths.length > 0 && (
              <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-md border border-border-subtle bg-surface-raised/50 p-2 font-mono text-xs">
                {stashPaths.map((file) => (
                  <li key={file} className="flex min-w-0 items-baseline gap-1.5">
                    <span className="max-w-full shrink-0 truncate text-foreground">{basename(file)}</span>
                    <span className="min-w-0 flex-1 truncate text-muted">{dirname(file)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Input
              autoFocus
              placeholder="Stash message (optional)"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') submitStash();
              }}
            />
            {stashPaths.length === 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                <Checkbox checked={includeUntracked} onCheckedChange={(v) => setIncludeUntracked(v === true)} />
                Include untracked files
              </label>
            )}
            {stashPaths.length === 0 && (
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
                <Checkbox checked={keepIndex} onCheckedChange={(v) => setKeepIndex(v === true)} />
                Keep staged changes in the index
              </label>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={submitStash}>
              Stash
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'stashBranch'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create branch from stash</DialogTitle>
            <DialogDescription>
              Branch from the stash&rsquo;s base commit, then apply the stashed changes.
            </DialogDescription>
          </DialogHeader>
          {stashBranchPreset && (
            <p className="truncate font-mono text-xs text-muted" title={stashBranchPreset.message}>
              {stashBranchPreset.message}
            </p>
          )}
          <Input
            autoFocus
            placeholder="Branch name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitStashBranch();
            }}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button disabled={busy || !name.trim()} onClick={submitStashBranch}>
              Create branch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'stashRename'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename stash</DialogTitle>
            <DialogDescription>Give this stash entry a clearer message.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="Stash message"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitStashRename();
            }}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button disabled={busy || !message.trim()} onClick={submitStashRename}>
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'rename'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename branch</DialogTitle>
            <DialogDescription>Renaming “{dialogContext}”.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submitRename();
            }}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button
              disabled={busy || !name.trim() || name.trim() === dialogContext}
              onClick={submitRename}
            >
              Rename
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'reset'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent
          onKeyDown={(e) => {
            const target = e.target as HTMLElement | null;
            const tag = target?.tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const key = e.key.toLowerCase();
            if (key === 'h') setResetMode('hard');
            else if (key === 'm') setResetMode('mixed');
            else if (key === 's') setResetMode('soft');
            else if (key === 'escape') closeDialog();
          }}
        >
          <DialogHeader>
            <DialogTitle>Reset branch</DialogTitle>
            <DialogDescription>
              Pick a mode, then click the target commit on the graph. Press Esc to cancel.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label="Reset mode">
            {RESET_MODES.map((mode) => {
              const selected = resetMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-keyshortcuts={mode.value[0]}
                  onClick={() => setResetMode(mode.value)}
                  className={cn(
                    'flex flex-col gap-0.5 rounded-md border px-3 py-2 text-left',
                    selected ? 'border-primary bg-primary/10' : 'border-border-subtle hover:bg-surface-raised',
                  )}
                >
                  <span
                    className={cn(
                      'flex items-center gap-2 text-sm font-medium',
                      mode.value === 'hard' ? 'text-danger' : 'text-foreground',
                    )}
                  >
                    <ShortcutLabel text={mode.label} shortcutKey={mode.value[0]} />
                    {mode.value === 'hard' && <Badge tone="danger">Destructive</Badge>}
                  </span>
                  <span className="text-xs text-muted">{mode.copy}</span>
                </button>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button onClick={armReset}>Pick target commit</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'mergePicker'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {mergeDirection === 'intoCurrent' ? 'Merge branch' : 'Merge into branch'}
            </DialogTitle>
            <DialogDescription>
              {mergeDirection === 'intoCurrent'
                ? `Pick a local branch to merge into ${headBranch || 'the current branch'}. The current branch stays checked out.`
                : `Pick a local branch to check out, then merge ${headBranch || 'the current branch'} into it.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Input
              autoFocus
              placeholder="Filter branches…"
              value={mergeFilter}
              onChange={(e) => setMergeFilter(e.target.value)}
            />
            <div className="flex max-h-56 flex-col gap-1 overflow-y-auto" role="radiogroup" aria-label="Branches">
              {mergeLocals.map((branch) => {
                const selected = mergeBranch === branch.name;
                return (
                  <button
                    key={branch.name}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setMergeBranch(branch.name)}
                    className={cn(
                      'flex items-center gap-2 rounded-md border px-3 py-2 text-left',
                      selected ? 'border-primary bg-primary/10' : 'border-border-subtle hover:bg-surface-raised',
                    )}
                  >
                    <span className="max-w-full flex-1 truncate font-mono text-sm text-foreground">
                      {branch.name}
                    </span>
                    {branch.ahead > 0 && <Badge tone="primary">↑{branch.ahead}</Badge>}
                    {branch.behind > 0 && <Badge tone="info">↓{branch.behind}</Badge>}
                  </button>
                );
              })}
              {mergeLocals.length === 0 && (
                <div className="px-1 py-2 text-xs text-faint">No other local branches.</div>
              )}
            </div>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <Checkbox
                checked={squashMerge}
                onCheckedChange={(v) => {
                  const on = v === true;
                  setSquashMerge(on);
                  if (on) setAlwaysMerge(false);
                }}
              />
              Squash merge — stage one commit with a combined message
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <Checkbox
                checked={alwaysMerge}
                disabled={squashMerge}
                onCheckedChange={(v) => setAlwaysMerge(v === true)}
              />
              Always create a merge commit
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button disabled={busy || !mergeBranch} onClick={submitMerge}>
              {mergeDirection === 'intoCurrent' ? 'Merge' : 'Checkout and merge'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === 'cherryPick'} onOpenChange={(o) => !o && closeDialog()}>
        <DialogContent
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cherryPickRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {pickOids.length > 1 ? `Cherry-pick ${pickOids.length} commits` : 'Cherry-pick commit'}
            </DialogTitle>
            <DialogDescription>
              {pickOids.length > 1
                ? `Apply these commits, oldest first, as new commits on ${repo?.headBranch ?? 'the current branch'}.`
                : `Apply this commit as a new commit on ${repo?.headBranch ?? 'the current branch'}.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-md border border-border-subtle bg-surface-raised px-2.5 py-2 text-xs">
              {pickCommits.map((commit) => (
                <div key={commit.oid} className="flex items-baseline gap-2">
                  <span className="shrink-0 font-mono text-muted">{commit.oid.slice(0, 8)}</span>
                  <span className="truncate text-foreground">{commit.summary}</span>
                </div>
              ))}
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-xs text-muted">
              <Checkbox
                checked={cherryPickRecordOrigin}
                onCheckedChange={(v) => setCherryPickRecordOrigin(v === true)}
              />
              <span className="flex flex-col gap-0.5">
                <span>{pickOids.length > 1 ? 'Reference the source commits' : 'Reference the source commit'}</span>
                <span className="opacity-70">
                  Appends “(cherry picked from commit …)” to{' '}
                  {pickOids.length > 1 ? 'each new message' : 'the new message'}, like git
                  cherry-pick -x. Useful when backporting between shared branches.
                </span>
              </span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={closeDialog}>
              Cancel
            </Button>
            <Button ref={cherryPickRef} disabled={busy} onClick={submitCherryPick}>
              {pickOids.length > 1 ? `Cherry-pick ${pickOids.length} commits` : 'Cherry-pick'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <OpenRepoDialog />
    </>
  );
}
