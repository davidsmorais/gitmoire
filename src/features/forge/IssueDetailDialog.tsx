import { useEffect, useState } from 'react';
import { CircleCheck, CircleDot, Copy, ExternalLink } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Spinner,
} from '@darkmagicstudios/design-system';
import type { IssueDetail } from '@darkmagicstudios/core';
import { forgeIssuePrompt } from '@darkmagicstudios/core';
import { toast } from 'sonner';
import { openExternal } from '@/core/ipc';
import { errorMessage } from '@/shared/copy';
import { timeAgo } from '@/shared/utils';
import { forgeProviderFor, useForge } from './store';

export function IssueDetailDialog() {
  const detailIssue = useForge((s) => s.detailIssue);
  const closeIssue = useForge((s) => s.closeIssue);
  const repoPath = useForge((s) => s.repoPath);
  const remote = useForge((s) => s.remote);

  const number = detailIssue?.number ?? null;
  const remoteUrl = remote?.webUrl ?? null;
  const open = detailIssue !== null;

  const [detail, setDetail] = useState<IssueDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (number === null || !repoPath || !remoteUrl) return;
    const current = useForge.getState().remote;
    const provider = current ? forgeProviderFor(repoPath, current) : null;
    setDetail(null);
    setError(null);
    if (!provider || !provider.supportsIssues) {
      setLoading(false);
      setError('This remote does not support issue details.');
      return;
    }
    let cancelled = false;
    setLoading(true);
    void provider.getIssue(number).then(
      (data) => {
        if (cancelled) return;
        setDetail(data);
        setLoading(false);
      },
      (err) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [number, repoPath, remoteUrl]);

  const issue = detail?.issue ?? detailIssue;
  if (!open || !issue) return null;

  const copyPrompt = () => {
    void navigator.clipboard.writeText(forgeIssuePrompt(issue, detail?.body));
    toast.success('Agent prompt copied');
  };

  const title = issue.title.trim() || `#${issue.number}`;
  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeIssue()}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2">
            {issue.state === 'closed' ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-primary" />
            ) : (
              <CircleDot className="mt-0.5 size-4 shrink-0 text-success" />
            )}
            <span className="min-w-0 flex-1">
              <span className="text-faint">#{issue.number}</span> {title}
            </span>
          </DialogTitle>
          <DialogDescription>Opened by {issue.author}.</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={issue.state === 'closed' ? 'neutral' : 'success'}>
              {issue.state === 'closed' ? 'Closed' : 'Open'}
            </Badge>
            {issue.labels.map((label) => (
              <Badge key={label}>{label}</Badge>
            ))}
            {issue.commentCount > 0 && (
              <span className="text-xs text-muted">
                {issue.commentCount} comment{issue.commentCount === 1 ? '' : 's'}
              </span>
            )}
            {issue.assignees.length > 0 && (
              <span className="text-xs text-muted">Assigned to {issue.assignees.join(', ')}</span>
            )}
            {issue.updatedAt > 0 && <span className="text-xs text-faint">Updated {timeAgo(issue.updatedAt)}</span>}
          </div>
          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">Description</h3>
            {loading && !detail ? (
              <div className="flex items-center gap-2 text-xs text-faint">
                <Spinner className="size-3.5" />
                Loading issue…
              </div>
            ) : error ? (
              <p className="text-xs text-danger [overflow-wrap:anywhere]">{error}</p>
            ) : detail?.body.trim() ? (
              <p className="max-h-80 overflow-y-auto whitespace-pre-wrap text-sm text-muted [overflow-wrap:anywhere]">
                {detail.body}
              </p>
            ) : (
              <p className="text-xs text-faint">No description.</p>
            )}
          </section>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={closeIssue}>
            Close
          </Button>
          <Button variant="secondary" onClick={copyPrompt}>
            <Copy className="size-3.5" />
            Copy agent prompt
          </Button>
          <Button onClick={() => void openExternal(issue.url)}>
            <ExternalLink className="size-3.5" />
            Open in browser
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
