import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ExternalLink,
  FileCode,
  Info,
  MessageSquare,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  SearchCheck,
  Send,
  Square,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Hint,
  Spinner,
  Textarea,
  cn,
} from '@darkmagicstudios/design-system';
import {
  parseUnifiedPatch,
  reviewSummaryParts,
  type ReviewDiffFile,
  type ReviewFinding,
  type ReviewPreset,
} from '@darkmagicstudios/core';
import { confirmDialog } from '@/components/confirm';
import { errorMessage } from '@/shared/copy';
import { openExternal } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useForge } from '@/features/forge/store';
import { useReview, agentLabel, openReviewStart, sessionPreset } from './store';
import type { ReviewSession } from './types';

const SEVERITY_LABELS: Record<ReviewFinding['severity'], string> = {
  issue: 'Issue',
  warn: 'Warning',
  info: 'Info',
};

const SEVERITY_ORDER: Record<ReviewFinding['severity'], number> = {
  issue: 0,
  warn: 1,
  info: 2,
};

function severityIcon(severity: ReviewFinding['severity']) {
  if (severity === 'issue') return <CircleAlert className="size-3.5 text-danger" />;
  if (severity === 'warn') return <TriangleAlert className="size-3.5 text-warn" />;
  return <Info className="size-3.5 text-info" />;
}

function findingsFor(session: ReviewSession, file: ReviewDiffFile): ReviewFinding[] {
  const active = session.findings.filter(
    (finding) => finding.path === file.path && finding.status !== 'discarded',
  );
  const inline = active.filter((finding) => finding.placement === 'inline');
  const fileLevel = active.filter((finding) => finding.placement !== 'inline');
  return [...inline, ...fileLevel];
}

function FindingCard({
  finding,
  editing,
  onEdit,
  onSave,
  onCancel,
  onDiscard,
  onRestore,
}: {
  finding: ReviewFinding;
  editing: boolean;
  onEdit: () => void;
  onSave: (body: string, suggestion: string) => void;
  onCancel: () => void;
  onDiscard: () => void;
  onRestore: () => void;
}) {
  const [body, setBody] = useState(finding.body);
  const [suggestion, setSuggestion] = useState(finding.suggestion ?? '');
  useEffect(() => {
    if (!editing) return;
    setBody(finding.body);
    setSuggestion(finding.suggestion ?? '');
  }, [editing, finding.body, finding.suggestion]);

  const discarded = finding.status === 'discarded';
  const posted = finding.status === 'posted';
  return (
    <div
      data-review-finding={finding.id}
      className={cn(
        'rounded-md border bg-surface px-3 py-2 text-xs',
        finding.severity === 'issue' ? 'border-danger/40' : finding.severity === 'warn' ? 'border-warn/40' : 'border-border-subtle',
        discarded && 'opacity-55',
      )}
    >
      <div className="flex items-center gap-1.5">
        {severityIcon(finding.severity)}
        <span className="font-medium text-foreground">{SEVERITY_LABELS[finding.severity]}</span>
        <span className="text-faint">·</span>
        <span className="font-mono text-[10px] text-muted">
          {finding.path}
          {finding.startLine > 0 ? `:${finding.startLine}${finding.endLine !== finding.startLine ? `-${finding.endLine}` : ''}` : ''}
        </span>
        {posted && <Badge tone="success">Posted</Badge>}
        {discarded && <Badge tone="neutral">Discarded</Badge>}
        <span className="ml-auto flex items-center gap-0.5">
          {!discarded && !posted && (
            <>
              <Hint label={editing ? 'Save changes' : 'Edit this finding'}>
                <Button variant="ghost" size="icon-sm" aria-label="Edit finding" onClick={onEdit}>
                  <Pencil className="size-3" />
                </Button>
              </Hint>
              <Hint label="Discard this finding">
                <Button variant="ghost" size="icon-sm" aria-label="Discard finding" onClick={onDiscard}>
                  <Trash2 className="size-3 text-danger" />
                </Button>
              </Hint>
            </>
          )}
          {discarded && (
            <Hint label="Restore this finding">
              <Button variant="ghost" size="icon-sm" aria-label="Restore finding" onClick={onRestore}>
                <RotateCcw className="size-3" />
              </Button>
            </Hint>
          )}
        </span>
      </div>
      {editing ? (
        <div className="mt-2 flex flex-col gap-2">
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={3}
            aria-label="Finding body"
            className="text-xs"
          />
          <Textarea
            value={suggestion}
            onChange={(event) => setSuggestion(event.target.value)}
            rows={2}
            aria-label="Finding suggestion"
            placeholder="Optional suggested replacement code"
            className="font-mono text-[11px]"
          />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
            <Button size="sm" onClick={() => onSave(body.trim(), suggestion.trim())} disabled={!body.trim()}>
              <Check className="size-3" /> Save
            </Button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-muted [overflow-wrap:anywhere]">
            {finding.body}
          </p>
          {finding.suggestion && (
            <pre className="mt-2 overflow-x-auto rounded border border-border-subtle bg-background p-2 font-mono text-[11px] leading-relaxed text-foreground">
              {finding.suggestion}
            </pre>
          )}
        </>
      )}
    </div>
  );
}

function FileSection({
  file,
  findings,
  editingId,
  onEdit,
  onSave,
  onCancel,
  onDiscard,
  onRestore,
}: {
  file: ReviewDiffFile;
  findings: ReviewFinding[];
  editingId: string | null;
  onEdit: (id: string) => void;
  onSave: (id: string, body: string, suggestion: string) => void;
  onCancel: () => void;
  onDiscard: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const parsed = useMemo(() => parseUnifiedPatch(file.patch, file.path), [file.patch, file.path]);
  const fileLevel = findings.filter((finding) => finding.placement !== 'inline');
  const inline = findings.filter((finding) => finding.placement === 'inline');
  const rows = useMemo(() => {
    const out: Array<{
      kind: 'hunk' | 'line';
      header?: string;
      line?: { kind: string; content: string; oldLine: number | null; newLine: number | null };
      key: string;
    }> = [];
    parsed.forEach((entry, entryIndex) => {
      entry.hunks.forEach((hunk, hunkIndex) => {
        out.push({ kind: 'hunk', header: hunk.header, key: `${entryIndex}-${hunkIndex}-h` });
        hunk.lines.forEach((line, lineIndex) => {
          out.push({
            kind: 'line',
            line,
            key: `${entryIndex}-${hunkIndex}-${lineIndex}`,
          });
        });
      });
    });
    return out;
  }, [parsed]);
  const capped = rows.length > 2000 && !showAll;
  const visible = capped ? rows.slice(0, 2000) : rows;

  const inlineByLine = useMemo(() => {
    const map = new Map<string, ReviewFinding[]>();
    for (const finding of inline) {
      const key = `${finding.side}:${finding.endLine}`;
      const list = map.get(key) ?? [];
      list.push(finding);
      map.set(key, list);
    }
    return map;
  }, [inline]);

  return (
    <section className="border-b border-border-subtle">
      <button
        type="button"
        className="sticky left-0 top-0 z-10 flex w-full items-center gap-2 bg-surface-raised/90 px-3 py-2 text-left backdrop-blur"
        onClick={() => setCollapsed((value) => !value)}
      >
        {collapsed ? (
          <ChevronRight className="size-3.5 shrink-0 text-faint" />
        ) : (
          <ChevronDown className="size-3.5 shrink-0 text-faint" />
        )}
        <FileCode className="size-3.5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{file.path}</span>
        {file.binary && <Badge tone="neutral">Binary</Badge>}
        {inline.length > 0 && (
          <Badge tone="info">
            {inline.length} finding{inline.length === 1 ? '' : 's'}
          </Badge>
        )}
        <span className="shrink-0 text-[10px]">
          <span className="text-success">+{file.additions}</span> <span className="text-danger">−{file.deletions}</span>
        </span>
      </button>
      {!collapsed && (
        <div className="px-3 pb-4 pt-2">
          {fileLevel.length > 0 && (
            <div className="mb-2 flex flex-col gap-2">
              {fileLevel.map((finding) => (
                <div key={finding.id} id={`finding-${finding.id}`}>
                  <FindingCard
                    finding={finding}
                    editing={editingId === finding.id}
                    onEdit={() => onEdit(finding.id)}
                    onSave={(body, suggestion) => onSave(finding.id, body, suggestion)}
                    onCancel={onCancel}
                    onDiscard={() => onDiscard(finding.id)}
                    onRestore={() => onRestore(finding.id)}
                  />
                </div>
              ))}
            </div>
          )}
          {file.binary ? (
            <p className="py-3 text-xs text-faint">Binary file — no inline review available.</p>
          ) : parsed.length === 0 ? (
            <p className="py-3 text-xs text-faint">No text diff.</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-border-subtle">
              <div className="min-w-max font-mono text-[11px] leading-5">
                {visible.map((row) => {
                  if (row.kind === 'hunk') {
                    return (
                      <div key={row.key} className="select-none border-y border-border-subtle bg-surface-raised/60 px-3 py-0.5 text-[10px] text-info">
                        {row.header}
                      </div>
                    );
                  }
                  const line = row.line as NonNullable<typeof row.line>;
                  const lineNumber = line.kind === 'deletion' ? line.oldLine : line.newLine;
                  const side = line.kind === 'deletion' ? 'old' : 'new';
                  const anchored = lineNumber !== null ? inlineByLine.get(`${side}:${lineNumber}`) ?? [] : [];
                  return (
                    <div key={row.key}>
                      <div
                        className={cn(
                          'flex min-w-full',
                          line.kind === 'addition' && 'bg-success/10',
                          line.kind === 'deletion' && 'bg-danger/10',
                        )}
                      >
                        <span className="w-10 shrink-0 select-none border-r border-border-subtle pr-1.5 text-right text-faint">
                          {line.oldLine ?? ''}
                        </span>
                        <span className="w-10 shrink-0 select-none border-r border-border-subtle pr-1.5 text-right text-faint">
                          {line.newLine ?? ''}
                        </span>
                        <span
                          className={cn(
                            'w-5 shrink-0 select-none text-center',
                            line.kind === 'addition' && 'text-success',
                            line.kind === 'deletion' && 'text-danger',
                          )}
                        >
                          {line.kind === 'addition' ? '+' : line.kind === 'deletion' ? '−' : ''}
                        </span>
                        <span className="whitespace-pre px-2 text-foreground">{line.content || ' '}</span>
                      </div>
                      {anchored.map((finding) => (
                        <div key={finding.id} id={`finding-${finding.id}`} className="mx-3 my-1.5">
                          <FindingCard
                            finding={finding}
                            editing={editingId === finding.id}
                            onEdit={() => onEdit(finding.id)}
                            onSave={(body, suggestion) => onSave(finding.id, body, suggestion)}
                            onCancel={onCancel}
                            onDiscard={() => onDiscard(finding.id)}
                            onRestore={() => onRestore(finding.id)}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })}
                {capped && (
                  <div className="flex items-center justify-between gap-2 border-t border-border-subtle px-3 py-2 text-[11px] text-muted">
                    <span>Showing the first 2,000 lines of this file.</span>
                    <Button variant="ghost" size="sm" onClick={() => setShowAll(true)}>
                      Show all
                    </Button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PostReviewDialog({
  open,
  onClose,
  session,
  preset,
}: {
  open: boolean;
  onClose: () => void;
  session: ReviewSession;
  preset: ReviewPreset;
}) {
  const posting = useReview((s) => s.posting);
  const postError = useReview((s) => s.postError);
  const postReview = useReview((s) => s.postReview);
  const checkOutdated = useReview((s) => s.checkOutdated);
  const [note, setNote] = useState('');
  const [checking, setChecking] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNote('');
    setError(null);
    setChecking(true);
    void checkOutdated()
      .then((moved) => setOutdated(moved || session.outdated === true))
      .catch(() => setOutdated(session.outdated === true))
      .finally(() => setChecking(false));
  }, [open, checkOutdated, session.id, session.outdated]);

  const active = session.findings.filter((finding) => finding.status !== 'discarded');
  const parts = reviewSummaryParts(active);
  const canPost = active.length > 0 && !posting && !checking;

  const submit = async () => {
    setError(null);
    try {
      const result = await postReview(note);
      if (result.url) {
        toast.success(
          `Review posted${result.posted > 0 ? ` — ${result.posted} inline comment${result.posted === 1 ? '' : 's'}` : ''}`,
          {
            action: {
              label: 'Open',
              onClick: () => void openExternal(result.url as string),
            },
          },
        );
      } else {
        toast.success('Review posted');
      }
      if (result.failed > 0) {
        toast.warning(`${result.failed} comment${result.failed === 1 ? '' : 's'} could not be posted`);
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !posting && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Post review</DialogTitle>
          <DialogDescription>
            {parts.inline.length} inline comment{parts.inline.length === 1 ? '' : 's'}
            {parts.file.length + parts.summary.length > 0
              ? `, ${parts.file.length + parts.summary.length} note${parts.file.length + parts.summary.length === 1 ? '' : 's'} in the summary`
              : ''}
            . This is the only step that sends anything to the provider.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {outdated && (
            <div className="flex items-start gap-2 rounded-md border border-warn/40 bg-warn/10 p-2.5 text-xs text-warn">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                The branch has new commits since this review ran. Line numbers may have moved, so some
                comments could land in the wrong place. Post anyway or rerun the review.
              </span>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs text-muted">Summary note (optional)</span>
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              placeholder={`Reviewed with ${preset.label} preset.`}
            />
            <span className="text-[11px] text-faint">
              The posted review carries a short summary with the finding count and any file-level notes.
            </span>
          </div>
          {(error || postError) && (
            <p className="text-xs text-danger [overflow-wrap:anywhere]">{error ?? postError}</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={posting}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!canPost}>
            {posting ? <Spinner className="text-primary-foreground" /> : <Send className="size-3.5" />}
            {posting ? 'Posting…' : outdated ? 'Post anyway' : 'Post review'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ReviewWorkspace() {
  const session = useReview((s) => s.session);
  const run = useReview((s) => s.run);
  const agents = useReview((s) => s.agents);
  const closeWorkspace = useReview((s) => s.closeWorkspace);
  const cancelRun = useReview((s) => s.cancelRun);
  const updateFinding = useReview((s) => s.updateFinding);
  const setFindingStatus = useReview((s) => s.setFindingStatus);
  const discardAll = useReview((s) => s.discardAll);
  const postError = useReview((s) => s.postError);
  const repository = useRepo((s) => s.repo);
  const hasForgeAccount = useForge((s) => s.hasAccount);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [postOpen, setPostOpen] = useState(false);
  const [severity, setSeverity] = useState<'all' | ReviewFinding['severity']>('all');
  const [showDiscarded, setShowDiscarded] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [fileLimit, setFileLimit] = useState(30);

  const preset = sessionPreset(session);
  const canPost =
    session?.target.kind === 'pullRequest' &&
    session.target.pullRequest !== undefined &&
    hasForgeAccount;

  useEffect(() => {
    setEditingId(null);
    setFocusId(null);
    setFileLimit(30);
  }, [session?.id]);

  useEffect(() => {
    if (!session) return;
    void useReview.getState().checkOutdated().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id]);

  useEffect(() => {
    if (!focusId) return;
    const target = document.querySelector(`[data-review-finding="${CSS.escape(focusId)}"]`);
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    setFocusId(null);
  }, [focusId]);

  const activeFindings = useMemo(() => {
    if (!session) return [];
    return session.findings
      .filter((finding) => (showDiscarded ? true : finding.status !== 'discarded'))
      .filter((finding) => (severity === 'all' ? true : finding.severity === severity))
      .slice()
      .sort(
        (a, b) =>
          a.path.localeCompare(b.path) ||
          a.startLine - b.startLine ||
          SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
      );
  }, [session, severity, showDiscarded]);

  if (!session) return null;

  const running = run?.status === 'running';
  const runLabel = run
    ? run.status === 'running'
      ? `${run.agentLabel} is reviewing…`
      : run.status === 'failed'
        ? `${run.agentLabel} failed`
        : `${run.agentLabel} ${run.status}`
    : null;

  const openRunAgain = () => {
    openReviewStart(
      session.target.kind === 'pullRequest' && session.target.pullRequest
        ? {
            kind: 'pullRequest',
            label: session.target.label,
            pullRequest: {
              ...session.target.pullRequest,
              headSha: session.target.headSha,
            },
          }
        : session.target.kind === 'branch'
          ? {
              kind: 'branch',
              label: session.target.label,
              base: session.target.base,
            }
          : { kind: 'working', label: session.target.label },
    );
  };

  const summaryFindings = session.findings.filter(
    (finding) => finding.status !== 'discarded' && (finding.placement ?? 'summary') !== 'inline',
  );
  const knownPaths = new Set(session.diff.files.map((file) => file.path));
  const generalFindings = summaryFindings.filter((finding) => !knownPaths.has(finding.path));

  return (
    <div className="flex h-full min-h-0 flex-col bg-background" aria-label="Agent review">
      <div className="glass-bar flex h-10 shrink-0 items-center gap-2 border-b border-border-subtle px-3">
        <SearchCheck className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 truncate text-xs font-medium text-foreground">Agent review</span>
        <Badge tone="neutral" className="max-w-56 truncate font-mono">
          {session.target.label}
        </Badge>
        <span className="hidden max-w-40 truncate text-[10px] text-faint lg:inline">
          {agentLabel(agents, session.agentId)} · {preset.label}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Hint label={running ? 'Stop the running review' : 'Run the review again'}>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 px-2"
              onClick={running ? cancelRun : openRunAgain}
            >
              {running ? <Square className="size-3 text-danger" /> : <Play className="size-3" />}
              {running ? 'Stop' : 'Run again'}
            </Button>
          </Hint>
          <Hint
            label={
              canPost
                ? 'Post the drafts to the provider'
                : session.target.kind === 'pullRequest'
                  ? 'Connect a hosting account for this remote first'
                  : 'Local-only review — drafts stay here'
            }
          >
            <span>
              <Button
                variant="secondary"
                size="sm"
                className="h-7 gap-1.5 px-2"
                disabled={
                  !canPost || running || session.findings.every((finding) => finding.status !== 'draft')
                }
                onClick={() => setPostOpen(true)}
              >
                <Send className="size-3" />
                Post review
              </Button>
            </span>
          </Hint>
          <Hint label="Discard every draft">
            <span>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-2 text-muted"
                disabled={!session.findings.some((finding) => finding.status === 'draft')}
                onClick={() => {
                  void confirmDialog({
                    title: 'Discard every draft?',
                    description: 'All draft findings in this review are discarded. Posted comments are kept.',
                    confirmLabel: 'Discard drafts',
                    destructive: true,
                  }).then((ok) => {
                    if (ok) discardAll();
                  });
                }}
              >
                <Trash2 className="size-3" />
                Discard all
              </Button>
            </span>
          </Hint>
          <Hint label="Close the review workspace">
            <Button variant="ghost" size="icon-sm" aria-label="Close review" onClick={closeWorkspace}>
              <X className="size-4" />
            </Button>
          </Hint>
        </span>
      </div>

      {run && (
        <div className="flex shrink-0 flex-col gap-1 border-b border-border-subtle bg-primary/5 px-3 py-2">
          <div className="flex items-center gap-2 text-xs">
            {run.status === 'running' ? (
              <Spinner className="size-3.5 text-primary" />
            ) : run.status === 'failed' ? (
              <TriangleAlert className="size-3.5 text-danger" />
            ) : (
              <Check className="size-3.5 text-success" />
            )}
            <span className="font-medium text-primary">{runLabel}</span>
            <span className="text-faint">
              {session.diff.files.length} file{session.diff.files.length === 1 ? '' : 's'}
            </span>
            {run.status === 'running' && (
              <Button variant="ghost" size="sm" className="ml-auto h-6 px-1.5 text-[11px]" onClick={cancelRun}>
                <Square className="size-2.5" /> Cancel
              </Button>
            )}
          </div>
          {run.lines.length > 0 && (
            <div className="max-h-16 overflow-y-auto rounded bg-background/70 px-2 py-1 font-mono text-[10px] leading-relaxed text-faint">
              {run.lines.slice(-6).map((line, index) => (
                <div key={`${index}-${line}`} className="truncate">
                  {line}
                </div>
              ))}
            </div>
          )}
          {run.error && <p className="text-[11px] text-danger [overflow-wrap:anywhere]">{run.error}</p>}
        </div>
      )}

      {(session.error || postError) && (
        <div className="flex items-start gap-2 border-b border-border-subtle bg-danger/5 px-3 py-2 text-xs text-danger">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span className="[overflow-wrap:anywhere]">{session.error ?? postError}</span>
        </div>
      )}

      {session.outdated && (
        <div className="flex items-start gap-2 border-b border-border-subtle bg-warn/10 px-3 py-2 text-xs text-warn">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>
            The head moved since this review ran against {session.headSha.slice(0, 8) || 'the old revision'}.
            Drafts may be outdated; rerun before posting for exact line numbers.
          </span>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-72 shrink-0 flex-col border-r border-border-subtle bg-surface/30">
          <div className="flex items-center gap-2 border-b border-border-subtle px-2.5 py-2">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Findings</span>
            <Badge tone="info">{session.findings.filter((finding) => finding.status === 'draft').length}</Badge>
            <span className="ml-auto flex items-center gap-1">
              <Hint label="Show or hide discarded findings">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Toggle discarded findings"
                  className={cn(showDiscarded && 'bg-surface-raised text-primary')}
                  onClick={() => setShowDiscarded((value) => !value)}
                >
                  <Info className="size-3" />
                </Button>
              </Hint>
            </span>
          </div>
          <div className="flex gap-1 border-b border-border-subtle px-2 py-1.5">
            {(['all', 'issue', 'warn', 'info'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setSeverity(value)}
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px] capitalize transition-colors',
                  severity === value
                    ? 'bg-primary/15 text-primary'
                    : 'text-faint hover:bg-surface-raised hover:text-foreground',
                )}
              >
                {value}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {activeFindings.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
                <MessageSquare className="size-6 text-faint" />
                <p className="text-xs text-muted">
                  {session.findings.length === 0
                    ? 'No drafts yet. Run an agent over this diff.'
                    : 'No findings match this filter.'}
                </p>
                {session.findings.length === 0 && (
                  <Button variant="secondary" size="sm" onClick={openRunAgain}>
                    <Play className="size-3" /> Run review
                  </Button>
                )}
              </div>
            ) : (
              activeFindings.map((finding) => (
                <button
                  key={finding.id}
                  type="button"
                  onClick={() => {
                    const fileIndex = session.diff.files.findIndex((file) => file.path === finding.path);
                    const scrollToFinding = () => {
                      const element = document.querySelector(
                        `[data-review-finding="${CSS.escape(finding.id)}"]`,
                      );
                      if (element) {
                        element.scrollIntoView({ block: 'center', behavior: 'smooth' });
                        setFocusId(finding.id);
                      } else if (fileIndex >= 0) {
                        document
                          .getElementById(`review-file-${finding.path}`)
                          ?.scrollIntoView({ block: 'start' });
                      }
                    };
                    if (fileIndex >= fileLimit) {
                      setFileLimit(fileIndex + 1);
                      requestAnimationFrame(scrollToFinding);
                    } else {
                      scrollToFinding();
                    }
                  }}
                  className="mb-1 flex w-full flex-col gap-1 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border-subtle hover:bg-surface-raised"
                >
                  <span className="flex items-center gap-1.5">
                    {severityIcon(finding.severity)}
                    <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted">
                      {finding.path.split('/').pop()}:{finding.startLine || '—'}
                    </span>
                    {finding.status === 'posted' && <Badge tone="success">Posted</Badge>}
                    {finding.status === 'discarded' && <Badge tone="neutral">Discarded</Badge>}
                    {finding.placement !== 'inline' && finding.status !== 'posted' && (
                      <Badge tone="neutral">File</Badge>
                    )}
                  </span>
                  <span className="line-clamp-2 text-[11px] leading-snug text-foreground">{finding.body}</span>
                </button>
              ))
            )}
          </div>
          <div className="border-t border-border-subtle px-2.5 py-2 text-[10px] text-faint">
            {session.diff.files.length} file{session.diff.files.length === 1 ? '' : 's'} reviewed
            {session.skippedFiles && session.skippedFiles.length > 0
              ? ` · ${session.skippedFiles.length} skipped for size`
              : ''}
            {session.diff.truncatedFiles
              ? ` · ${session.diff.truncatedFiles} file${session.diff.truncatedFiles === 1 ? '' : 's'} may not be loaded`
              : ''}
          </div>
        </aside>

        <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {generalFindings.length > 0 && (
            <section className="border-b border-border-subtle p-3">
              <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-faint">
                Findings outside this diff
              </h3>
              <div className="flex flex-col gap-2">
                {generalFindings.map((finding) => (
                  <div key={finding.id} id={`finding-${finding.id}`}>
                    <FindingCard
                      finding={finding}
                      editing={editingId === finding.id}
                      onEdit={() => setEditingId(finding.id)}
                      onSave={(body, suggestion) => {
                        updateFinding(finding.id, { body, suggestion: suggestion || undefined });
                        setEditingId(null);
                      }}
                      onCancel={() => setEditingId(null)}
                      onDiscard={() => setFindingStatus(finding.id, 'discarded')}
                      onRestore={() => setFindingStatus(finding.id, 'draft')}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {session.diff.files.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <FileCode className="size-8 text-faint" />
              <p className="text-sm text-muted">This diff has no text files.</p>
            </div>
          ) : (
            <>
              {session.diff.files.slice(0, fileLimit).map((file) => (
                <div key={file.path} id={`review-file-${file.path}`}>
                  <FileSection
                    file={file}
                    findings={findingsFor(session, file)}
                    editingId={editingId}
                    onEdit={setEditingId}
                    onSave={(id, body, suggestion) => {
                      updateFinding(id, { body, suggestion: suggestion || undefined });
                      setEditingId(null);
                    }}
                    onCancel={() => setEditingId(null)}
                    onDiscard={(id) => setFindingStatus(id, 'discarded')}
                    onRestore={(id) => setFindingStatus(id, 'draft')}
                  />
                </div>
              ))}
              {session.diff.files.length > fileLimit && (
                <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-3 py-2 text-xs text-muted">
                  <span>
                    Showing {fileLimit} of {session.diff.files.length} files.
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => setFileLimit(session.diff.files.length)}>
                    Show all files
                  </Button>
                </div>
              )}
            </>
          )}

          <div className="flex flex-col items-center gap-2 px-4 py-6 text-center">
            <Bot className="size-5 text-faint" />
            <p className="text-[11px] text-faint">
              {session.postedAt
                ? `Posted ${new Date(session.postedAt).toLocaleString()}.`
                : repository
                  ? 'Nothing leaves this machine until you press Post review.'
                  : 'Local-only review.'}
            </p>
            {session.target.kind === 'pullRequest' && session.target.pullRequest && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void openExternal(session.target.pullRequest?.url ?? '')}
              >
                <ExternalLink className="size-3" /> Open on provider
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="glass-bar flex h-8 shrink-0 items-center gap-2 border-t border-border-subtle px-3 text-[10px] text-faint">
        <Bug className="size-3" />
        <span>
          {session.findings.filter((finding) => finding.status === 'draft').length} draft
          {session.findings.filter((finding) => finding.status === 'draft').length === 1 ? '' : 's'} ·{' '}
          {summaryFindings.length} will land in the summary
        </span>
        <span className="ml-auto flex items-center gap-1">
          <RefreshCw className="size-3" />
          {session.target.kind === 'working'
            ? 'Snapshot at run time'
            : session.outdated
              ? 'Head moved'
              : 'Anchored to current diff'}
        </span>
      </div>

      <PostReviewDialog open={postOpen} onClose={() => setPostOpen(false)} session={session} preset={preset} />
    </div>
  );
}
