import { useMemo, useRef, useState } from 'react';
import { GitCommitHorizontal, Layers, Minus, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { BatchCommit, WorkingStatFile, WorkUnitFile } from '@darkmagicstudios/core';
import { aiCapabilities, applyCommitPrefix, renderCommitPrefix } from '@darkmagicstudios/core';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Spinner,
  Textarea,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { aiConfigured, getAiProvider } from '@/features/ai/client';
import { useAiWork } from '@/features/ai/workStore';
import { useSettings } from '@/features/settings/store';
import { ensureRepoProfile } from '@/features/settings/profiles';
import { captureDiscardUndo, useUndo } from '@/features/history/undoStore';
import { modKey } from '@/shared/utils';
import { celebrateCommit } from '@/shared/easterEggs';
import { DONE, failToast } from '@/shared/copy';
import { useCommitDraft } from '@/features/commit/draftStore';
import { commitBatchWithLfsGuard, commitWithLfsGuard } from '@/features/commit/lfsGuard';
import { CommitPrefixPicker } from '@/features/commit/CommitPrefixPicker';
import { AtomicCommitsDialog } from '@/features/commit/AtomicCommitsDialog';
import { refreshAgentGit } from './refreshAgentGit';

const EMPTY_SELECTIONS: string[] = [];

export function AgentsCommitPanel({ repoPath, files }: { repoPath: string; files: WorkingStatFile[] }) {
  const message = useCommitDraft((s) => s.drafts[repoPath] ?? '');
  const setMessage = (text: string) => useCommitDraft.getState().setDraft(repoPath, text);
  const globalPrefixes = useSettings((s) => s.commitPrefixes);
  const prefixesOverrides = useSettings((s) => s.commitPrefixesOverrides);
  const globalTemplate = useSettings((s) => s.commitPrefixTemplate);
  const templateOverrides = useSettings((s) => s.commitPrefixTemplateOverrides);
  const prefixOverridden = Object.hasOwn(prefixesOverrides, repoPath);
  const commitPrefixes = prefixOverridden ? (prefixesOverrides[repoPath] ?? []) : globalPrefixes;
  const commitPrefixTemplate = Object.hasOwn(templateOverrides, repoPath)
    ? (templateOverrides[repoPath] ?? '')
    : globalTemplate;
  const prefixSelections = useCommitDraft((s) => s.prefixSelections[repoPath] ?? EMPTY_SELECTIONS);
  const activePrefixes = useMemo(
    () =>
      commitPrefixes.map((list, index) =>
        list.values.includes(prefixSelections[index] ?? '') ? (prefixSelections[index] ?? '') : '',
      ),
    [commitPrefixes, prefixSelections],
  );
  const buildMessage = (text: string) =>
    applyCommitPrefix(renderCommitPrefix(commitPrefixes, activePrefixes, commitPrefixTemplate), text);
  const createPrefixValue = (index: number, raw: string) => {
    const value = raw.trim();
    const list = commitPrefixes[index];
    if (!value || !list || list.values.includes(value)) return;
    const next = commitPrefixes.map((entry, i) =>
      i === index ? { ...entry, values: [...entry.values, value] } : entry,
    );
    if (prefixOverridden) useSettings.getState().setRepoCommitPrefixes(repoPath, next);
    else useSettings.getState().setCommitPrefixes(next);
  };

  const stagedCount = files.filter((file) => file.staged).length;
  const unstagedCount = files.filter((file) => file.unstaged).length;
  const hasChanges = files.length > 0;
  const [committing, setCommitting] = useState(false);
  const committingRef = useRef(false);
  const [atomicPlan, setAtomicPlan] = useState<BatchCommit[] | null>(null);
  const [atomicFiles, setAtomicFiles] = useState<WorkUnitFile[]>([]);
  const [atomicBusy, setAtomicBusy] = useState(false);
  const atomicRunRef = useRef(0);
  const messageRef = useRef<HTMLTextAreaElement | null>(null);

  const run = async (op: () => Promise<unknown>, label: string) => {
    try {
      await op();
      await refreshAgentGit(repoPath);
    } catch (error) {
      failToast(label, error);
    }
  };

  const discardAll = async () => {
    if (unstagedCount === 0) {
      toast.info('No unstaged changes to discard');
      return;
    }
    const ok = await confirmDialog({
      title: `Discard ${unstagedCount} unstaged change${unstagedCount === 1 ? '' : 's'}?`,
      description:
        `Unstaged changes are reverted and untracked files are removed. Use ${modKey()}+Z to restore what the snapshot captured.`,
      confirmLabel: 'Discard',
      destructive: true,
    });
    if (!ok) return;
    try {
      let remaining: string[] = [];
      await captureDiscardUndo(repoPath, 'Discard all unstaged', async () => {
        remaining = await ipc.discardAll(repoPath);
      });
      await refreshAgentGit(repoPath);
      if (remaining.length > 0) {
        const listed =
          remaining.slice(0, 3).join(', ') +
          (remaining.length > 3 ? ` +${remaining.length - 3} more` : '');
        toast.error(`${remaining.length} change${remaining.length === 1 ? '' : 's'} could not be discarded: ${listed}`);
        return;
      }
      toast.success(`Discarded ${unstagedCount} change${unstagedCount === 1 ? '' : 's'}`);
    } catch (error) {
      failToast('Discard', error);
    }
  };

  const generateAtomicPlan = async (adjustment?: string) => {
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    const runId = ++atomicRunRef.current;
    const showOverlay = atomicPlan === null;
    const activityRun = showOverlay
      ? useAiWork.getState().startActivity('atomic', 'Splitting your changes into commits…')
      : null;
    setAtomicBusy(true);
    try {
      const info = await ipc.repoInfo(repoPath);
      if (info.state !== 'clean') {
        toast.info(`Atomic commits are unavailable while the repository is ${info.state}`);
        return;
      }
      const units = await ipc.workdirUnits(repoPath);
      if (atomicRunRef.current !== runId) return;
      if (units.length === 0) {
        toast.info('There are no changes to commit');
        return;
      }
      const plan = await aiCapabilities.planAtomicCommits(getAiProvider(), {
        files: units,
        style: useSettings.getState().aiStyle.atomic,
        adjustment,
      });
      if (atomicRunRef.current !== runId) return;
      setAtomicFiles(units);
      setAtomicPlan(plan);
    } catch (error) {
      if (atomicRunRef.current === runId) failToast('AI request', error);
    } finally {
      if (atomicRunRef.current === runId) setAtomicBusy(false);
      if (activityRun !== null) useAiWork.getState().endActivity(activityRun);
    }
  };

  const cancelAtomic = () => {
    atomicRunRef.current += 1;
    setAtomicPlan(null);
    setAtomicFiles([]);
    useAiWork.getState().stopActivity();
  };

  const approveAtomicPlan = async (commits: BatchCommit[]) => {
    if (commits.length === 0) return;
    setAtomicBusy(true);
    try {
      const created = await commitBatchWithLfsGuard(repoPath, commits);
      toast.success(`Created ${created.length} commit${created.length === 1 ? '' : 's'}`);
      setAtomicPlan(null);
      setAtomicFiles([]);
      await refreshAgentGit(repoPath);
    } catch (error) {
      failToast('Atomic commits', error);
    } finally {
      setAtomicBusy(false);
    }
  };

  const commit = async () => {
    const out = buildMessage(message).trim();
    if (!out || committingRef.current || stagedCount === 0) return;
    committingRef.current = true;
    setCommitting(true);
    try {
      await ensureRepoProfile(repoPath);
      const runHooks = useSettings.getState().effectiveRunHooks(repoPath);
      const firstLine = out.split('\n')[0].slice(0, 50);
      await useUndo.getState().tracked({
        path: repoPath,
        kind: 'commit',
        label: `commit "${firstLine}"`,
        action: () => commitWithLfsGuard(repoPath, out, runHooks),
      });
      useCommitDraft.getState().pushHistory(repoPath, out);
      useCommitDraft.getState().setDraft(repoPath, '');
      useCommitDraft.getState().clearPrefixSelections(repoPath);
      toast.success(DONE.committed);
      celebrateCommit();
      await refreshAgentGit(repoPath);
    } catch (error) {
      failToast('Commit', error);
    } finally {
      committingRef.current = false;
      setCommitting(false);
    }
  };

  return (
    <>
      <div className="shrink-0 border-t border-border-subtle bg-surface/40 p-2">
        <div
          className={cn(
            'rounded-md border border-border bg-surface shadow-sm transition-colors',
            'focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/60',
          )}
        >
          {commitPrefixes.length > 0 && (
            <div className="[&_input]:max-w-full">
              <CommitPrefixPicker
                lists={commitPrefixes}
                selections={activePrefixes}
                onChange={(index, value) =>
                  useCommitDraft.getState().setPrefixSelection(repoPath, index, value)
                }
                onCreateValue={createPrefixValue}
                onDone={() => messageRef.current?.focus()}
              />
            </div>
          )}
          <Textarea
            ref={messageRef}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault();
                void commit();
              }
            }}
            rows={2}
            aria-label="Commit message"
            placeholder="Commit message"
            spellCheck
            className="min-h-[52px] resize-none rounded-none border-0 bg-transparent px-2 py-1.5 font-mono text-xs leading-relaxed text-foreground shadow-none focus-visible:border-0 focus-visible:ring-0"
          />
        </div>
        <div className="mt-1.5 flex items-center gap-1">
          <DropdownMenu>
            <Hint label="Stage, unstage, or discard">
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-7 shrink-0"
                  aria-label="Change actions"
                  disabled={!hasChanges}
                >
                  <MoreHorizontal className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent align="start" side="top">
              <DropdownMenuItem
                disabled={unstagedCount === 0}
                onClick={() => void run(() => ipc.stageAll(repoPath), 'Stage')}
              >
                <Plus /> Stage all changes
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={stagedCount === 0}
                onClick={() => void run(() => ipc.unstageAll(repoPath), 'Unstage')}
              >
                <Minus /> Unstage all changes
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                destructive
                disabled={unstagedCount === 0}
                onClick={() => void discardAll()}
              >
                <Trash2 /> Discard all unstaged changes
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Hint label="Split changes into atomic commits with AI">
            <Button
              variant="ghost"
              size="icon-sm"
              className="size-7 shrink-0"
              aria-label="Atomic commits"
              disabled={!hasChanges || committing || atomicBusy}
              onClick={() => void generateAtomicPlan()}
            >
              <Layers className="size-3.5 text-primary" />
            </Button>
          </Hint>
          <Button
            size="sm"
            className="ml-auto h-7 gap-1 px-2 text-xs"
            disabled={committing || atomicBusy || !message.trim() || stagedCount === 0}
            onClick={() => void commit()}
          >
            {committing ? <Spinner className="text-primary-foreground" /> : <GitCommitHorizontal className="size-3.5" />}
            Commit{stagedCount > 0 ? ` ${stagedCount}` : ''}
          </Button>
        </div>
      </div>
      <AtomicCommitsDialog
        open={atomicPlan !== null}
        onOpenChange={(open) => {
          if (!open) cancelAtomic();
        }}
        plan={atomicPlan ?? []}
        files={atomicFiles}
        busy={atomicBusy}
        onApprove={(commits) => void approveAtomicPlan(commits)}
        onRetry={(note) => void generateAtomicPlan(note)}
        onCancel={cancelAtomic}
      />
    </>
  );
}
