import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { CommitInfo } from '@darkmagicstudios/core';
import {
  aiCapabilities,
  isAiAbortError,
  buildRewordTodo,
  editMessageBlocker,
  joinCommitMessage,
  splitCommitMessage,
} from '@darkmagicstudios/core';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
  Hint,
  Textarea,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc } from '@/core/ipc';
import { askRetagOnAmend } from '@/features/commit/amendTags';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { useUi, type DialogContext } from '@/features/ui/store';
import { useUndo } from '@/features/history/undoStore';
import { aiConfigured, getAiProvider } from '@/features/ai/client';
import { diffToText } from '@/features/ai/diffText';
import { useSettings } from '@/features/settings/store';
import { failToast } from '@/shared/copy';
import { confirmForcePush } from '@/features/repository/syncActions';

const DESCRIPTION_MIN = 72;
const DESCRIPTION_AUTO_MAX = 260;
const DESCRIPTION_MAX = 600;

function fullMessage(commit: CommitInfo): string {
  return commit.body ? `${commit.summary}\n\n${commit.body}` : commit.summary;
}

function contextOid(context: DialogContext): string {
  if (typeof context === 'string') return context;
  return context && 'oid' in context ? (context.oid ?? '') : '';
}

function stillOpenFor(oid: string): boolean {
  const ui = useUi.getState();
  return ui.dialog === 'editCommitMessage' && contextOid(ui.dialogContext) === oid;
}

export function EditCommitMessageDialog() {
  const repo = useRepo((s) => s.repo);
  const dialog = useUi((s) => s.dialog);
  const dialogContext = useUi((s) => s.dialogContext);
  const closeDialog = useUi((s) => s.closeDialog);

  const open = dialog === 'editCommitMessage' && Boolean(dialogContext);
  const oid = open ? contextOid(dialogContext) : '';
  const path = repo?.path ?? '';

  const [commit, setCommit] = useState<CommitInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [descriptionHeight, setDescriptionHeight] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const aiRunRef = useRef(0);
  const aiControllerRef = useRef<AbortController | null>(null);
  const draftRef = useRef({ summary, body });
  draftRef.current = { summary, body };
  const aiDraftStateRef = useRef<{
    previous: { summary: string; body: string };
    lastWritten: { summary: string; body: string };
  } | null>(null);
  const summaryRef = useRef<HTMLInputElement | null>(null);
  const descriptionRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!oid || !path) return;
    aiRunRef.current += 1;
    aiControllerRef.current?.abort();
    aiControllerRef.current = null;
    aiDraftStateRef.current = null;
    setAiBusy(false);
    setCommit(null);
    setSaving(false);
    setSummary('');
    setBody('');
    setDescriptionHeight(null);
    setLoading(true);
    void (async () => {
      try {
        const info = await ipc.commitInfo(path, oid);
        if (!stillOpenFor(oid)) return;
        const blocker = editMessageBlocker(info);
        if (blocker) {
          toast.error(blocker);
          useUi.getState().closeDialog();
          return;
        }
        const head = info.isHead || useRepo.getState().repo?.headOid === info.oid;
        if (!head) {
          const range = await ipc.rebaseCommits(path, info.parents[0]);
          if (!stillOpenFor(oid)) return;
          buildRewordTodo(range, info.oid, fullMessage(info));
        }
        const parts = splitCommitMessage(fullMessage(info));
        setCommit(info);
        setSummary(parts.summary);
        setBody(parts.body);
        setLoading(false);
      } catch (error) {
        if (!stillOpenFor(oid)) return;
        toast.error(`Could not load the commit: ${(error as { message?: string }).message ?? error}`);
        useUi.getState().closeDialog();
      }
    })();
    return () => {
      aiControllerRef.current?.abort();
      aiControllerRef.current = null;
    };
  }, [oid, path]);

  const applyDescriptionHeight = (el: HTMLTextAreaElement | null, fixed: number | null) => {
    if (!el) return;
    if (fixed !== null) {
      el.style.height = `${fixed}px`;
      return;
    }
    el.style.height = 'auto';
    el.style.height = `${Math.max(DESCRIPTION_MIN, Math.min(el.scrollHeight, DESCRIPTION_AUTO_MAX))}px`;
  };

  useEffect(() => {
    applyDescriptionHeight(descriptionRef.current, descriptionHeight);
  }, [body, descriptionHeight, commit]);

  useEffect(() => {
    if (commit) summaryRef.current?.focus();
  }, [commit]);

  const attachDescription = (el: HTMLTextAreaElement | null) => {
    descriptionRef.current = el;
    applyDescriptionHeight(el, descriptionHeight);
  };

  const startResize = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const el = descriptionRef.current;
    if (!el) return;
    const startY = event.clientY;
    const startHeight = el.getBoundingClientRect().height;
    setResizing(true);
    const onMove = (e: MouseEvent) => {
      setDescriptionHeight(
        Math.round(
          Math.min(DESCRIPTION_MAX, Math.max(DESCRIPTION_MIN, startHeight + (startY - e.clientY))),
        ),
      );
    };
    const onUp = () => {
      setResizing(false);
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const isHead = commit !== null && (commit.isHead || repo?.headOid === commit.oid);
  const canSave = commit !== null && !saving && summary.trim().length > 0;

  const save = async () => {
    if (!commit || !path || saving || aiBusy || !summary.trim()) return;
    const target = commit;
    const message = joinCommitMessage(summary, body).trim();
    const label = `edit message of ${target.shortOid}`;
    setSaving(true);
    try {
      const current = await ipc.commitInfo(path, target.oid);
      const headNow = current.isHead || useRepo.getState().repo?.headOid === current.oid;
      if (current.onRemote !== target.onRemote || headNow !== isHead) {
        toast.error('This commit changed since the dialog opened — reopen it to try again');
        closeDialog();
        return;
      }
      if (current.onRemote) {
        const repoState = useRepo.getState();
        const remote = repoState.remotes[0]?.name ?? 'origin';
        const branch = repoState.repo?.headBranch ?? null;
        if (!(await confirmForcePush(remote, branch))) return;
      }
      if (headNow) {
        const retag = await askRetagOnAmend(path);
        if (retag === null) return;
        await useUndo.getState().tracked({
          path,
          kind: 'commit',
          label,
          action: () => ipc.amendMessage(path, message, retag),
        });
      } else {
        const parentOid = target.parents[0];
        if (!parentOid) {
          toast.error('The first commit of the repository has no parent to rewrite it against');
          return;
        }
        const range = await ipc.rebaseCommits(path, parentOid);
        const todo = buildRewordTodo(range, target.oid, message);
        await useUndo.getState().tracked({
          path,
          kind: 'rebase',
          label,
          action: () => ipc.rebaseInteractive(path, parentOid, todo),
          shouldRecord: (r) => r.status === 'ok',
        });
      }
      toast.success(
        current.onRemote
          ? 'Commit message updated — force push to update the remote'
          : 'Commit message updated',
      );
      closeDialog();
      await useRepo.getState().refresh();
      await useGraph.getState().reload(path);
    } catch (error) {
      toast.error(`Could not edit the commit message: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setSaving(false);
    }
  };

  const restoreAiDraft = () => {
    const state = aiDraftStateRef.current;
    aiDraftStateRef.current = null;
    if (!state) return;
    if (
      draftRef.current.summary === state.lastWritten.summary &&
      draftRef.current.body === state.lastWritten.body
    ) {
      setSummary(state.previous.summary);
      setBody(state.previous.body);
    }
  };

  const generateMessage = async () => {
    if (aiBusy) {
      aiRunRef.current += 1;
      aiControllerRef.current?.abort();
      aiControllerRef.current = null;
      restoreAiDraft();
      setAiBusy(false);
      return;
    }
    if (!commit || !path) return;
    if (!aiConfigured()) {
      toast.info('Configure an AI provider in Settings first');
      return;
    }
    const target = commit;
    const run = ++aiRunRef.current;
    const controller = new AbortController();
    aiControllerRef.current?.abort();
    aiControllerRef.current = controller;
    aiDraftStateRef.current = null;
    const stillRunning = () => aiRunRef.current === run && stillOpenFor(target.oid);
    setAiBusy(true);
    try {
      const diffs = await ipc.diffCommit(path, target.oid);
      if (!stillRunning()) return;
      let streamed = '';
      const generated = await aiCapabilities.generateCommitMessage(
        getAiProvider(),
        diffToText(diffs),
        {
          style: useSettings.getState().effectiveCommitStyle(path),
          branch: useRepo.getState().repo?.headBranch ?? null,
        },
        {
          signal: controller.signal,
          onDelta: (delta) => {
            streamed += delta;
            if (!stillRunning()) return;
            const parts = splitCommitMessage(streamed);
            const previous = aiDraftStateRef.current
              ? aiDraftStateRef.current.previous
              : { summary: draftRef.current.summary, body: draftRef.current.body };
            aiDraftStateRef.current = { previous, lastWritten: parts };
            draftRef.current = parts;
            setSummary(parts.summary);
            setBody(parts.body);
          },
        },
      );
      if (!stillRunning()) return;
      aiDraftStateRef.current = null;
      const parts = splitCommitMessage(generated);
      setSummary(parts.summary);
      setBody(parts.body);
      setDescriptionHeight(null);
    } catch (error) {
      if (stillRunning()) restoreAiDraft();
      if (stillRunning() && !isAiAbortError(error)) failToast('AI request', error);
    } finally {
      if (aiControllerRef.current === controller) aiControllerRef.current = null;
      if (aiRunRef.current === run) setAiBusy(false);
    }
  };

  const onFieldKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void save();
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        if (saving) return;
        closeDialog();
      }}
    >
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit commit message</DialogTitle>
          <DialogDescription>
            {isHead
              ? 'Rewrites the message of the latest commit. Staged and unstaged changes stay as they are.'
              : `Rewrites ${commit?.shortOid.slice(0, 7) ?? ''} and every commit above it. The working tree must be clean.`}
          </DialogDescription>
        </DialogHeader>
        {loading ? (
          <div className="flex h-32 items-center justify-center">
            <Spinner />
          </div>
        ) : (
          <div
            className={cn(
              'rounded-md border border-border bg-surface shadow-sm transition-colors',
              'focus-within:border-primary/60 focus-within:ring-2 focus-within:ring-primary/60',
            )}
          >
            <div className="flex items-center">
              <input
                ref={summaryRef}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                onKeyDown={(e) => {
                  onFieldKeyDown(e);
                  if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                    e.preventDefault();
                    descriptionRef.current?.focus();
                  }
                }}
                placeholder="Summary"
                aria-label="Commit summary"
                spellCheck
                className={cn(
                  'h-9 min-w-0 flex-1 bg-transparent pl-3 font-mono text-sm font-medium text-foreground outline-none',
                  'placeholder:font-normal placeholder:text-faint',
                  summary.length > 50 ? 'pr-20' : 'pr-3',
                )}
              />
              {summary.length > 50 && (
                <span
                  className={cn(
                    'pointer-events-none pr-3 font-mono text-[10px] tabular-nums',
                    summary.length > 72 ? 'text-danger' : 'text-faint',
                  )}
                  title="Summary length (50 recommended, 72 max)"
                >
                  {summary.length}/72
                </span>
              )}
              <Hint label={aiBusy ? 'Stop generating' : 'Generate message from this commit'}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={aiBusy ? 'Stop generating' : 'Generate commit message with AI'}
                  disabled={saving}
                  onClick={() => void generateMessage()}
                  className="mr-1"
                >
                  {aiBusy ? <Spinner /> : <Sparkles className="size-3.5 text-primary" />}
                </Button>
              </Hint>
            </div>
            <div className="mx-3 h-px bg-border-subtle" />
            <div className="relative">
              <div
                role="separator"
                aria-orientation="horizontal"
                aria-label="Resize description"
                title="Drag to resize · double-click to reset"
                onMouseDown={startResize}
                onDoubleClick={() => setDescriptionHeight(null)}
                className="group/handle absolute -top-1 left-0 right-0 z-10 flex h-2 cursor-row-resize items-center justify-center"
              >
                <span
                  className={cn(
                    'h-0.5 w-10 rounded-full transition-colors',
                    resizing ? 'bg-primary' : 'bg-transparent group-hover/handle:bg-primary/60',
                  )}
                />
              </div>
              <Textarea
                ref={attachDescription}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={onFieldKeyDown}
                placeholder="Description — what changed and why  ·  ⌘⏎ to save"
                aria-label="Commit description"
                className={cn(
                  'min-h-[72px] resize-none rounded-none border-0 bg-transparent px-3 py-2 font-mono text-xs leading-relaxed text-foreground shadow-none focus-visible:ring-0 focus-visible:border-0',
                  descriptionHeight === null ? 'max-h-[260px]' : 'max-h-[600px] overflow-y-auto',
                )}
              />
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={closeDialog} disabled={saving}>
            Cancel
          </Button>
          <Button disabled={!canSave || aiBusy} onClick={() => void save()}>
            {saving && <Spinner className="text-primary-foreground" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
