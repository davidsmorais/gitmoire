import { useEffect, useState } from 'react';
import {
  CircleCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  SearchCheck,
} from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Separator,
  Spinner,
} from '@darkmagicstudios/design-system';
import {
  forgeNoun,
  forgeSupportsReview,
  type PullRequestChecks,
  type PullRequestCheckState,
  type PullRequestCommit,
  type PullRequestDetail,
  type PullRequestReviewState,
  type PullRequestState,
} from '@darkmagicstudios/core';
import { openExternal } from '@/core/ipc';
import { errorMessage } from '@/shared/copy';
import { timeAgo } from '@/shared/utils';
import { openReviewStart } from '@/features/review/store';
import { forgeProviderFor, useForge } from './store';

type Tone = 'neutral' | 'primary' | 'success' | 'danger' | 'info';

const STATE_LABELS: Record<PullRequestState, string> = {
  open: 'Open',
  merged: 'Merged',
  closed: 'Closed',
};

const CHECK_LABELS: Record<PullRequestCheckState, string> = {
  passing: 'Passing',
  pending: 'Pending',
  failing: 'Failing',
};

const REVIEW_LABELS: Record<PullRequestReviewState, string> = {
  approved: 'Approved',
  changes_requested: 'Changes requested',
  pending: 'Review pending',
  none: 'No reviewers',
};

function stateTone(state: PullRequestState): Tone {
  if (state === 'merged') return 'primary';
  if (state === 'open') return 'info';
  return 'neutral';
}

function checkTone(state: PullRequestCheckState): Tone {
  if (state === 'passing') return 'success';
  if (state === 'failing') return 'danger';
  return 'info';
}

function CheckMark({ state }: { state: PullRequestCheckState }) {
  if (state === 'passing') return <CircleCheck className="size-3.5 shrink-0 text-success" />;
  if (state === 'failing') return <CircleX className="size-3.5 shrink-0 text-danger" />;
  return <CircleDashed className="size-3.5 shrink-0 text-info" />;
}

export function PullRequestDetailDialog() {
  const detailPr = useForge((s) => s.detailPr);
  const closeDetail = useForge((s) => s.closeDetail);
  const repoPath = useForge((s) => s.repoPath);
  const remote = useForge((s) => s.remote);

  const number = detailPr?.number ?? null;
  const remoteUrl = remote?.webUrl ?? null;
  const open = detailPr !== null;

  const [detail, setDetail] = useState<PullRequestDetail | null>(null);
  const [commits, setCommits] = useState<PullRequestCommit[] | null>(null);
  const [checks, setChecks] = useState<PullRequestChecks | null>(null);
  const [checksLoaded, setChecksLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (number === null || !repoPath || !remoteUrl) return;
    const current = useForge.getState().remote;
    const provider = current ? forgeProviderFor(repoPath, current) : null;
    if (!provider) {
      setDetail(null);
      setCommits(null);
      setChecks(null);
      setChecksLoaded(true);
      setLoading(false);
      setError('This remote does not support pull request details.');
      return;
    }
    let cancelled = false;
    setDetail(null);
    setCommits(null);
    setChecks(null);
    setChecksLoaded(false);
    setLoading(true);
    setError(null);
    void provider.getPullRequest(number).then(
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
    void provider.listPullRequestCommits(number).then(
      (data) => {
        if (!cancelled) setCommits(data);
      },
      () => {
        if (!cancelled) setCommits([]);
      },
    );
    void provider.listPullRequestChecks(number).then(
      (data) => {
        if (cancelled) return;
        setChecks(data);
        setChecksLoaded(true);
      },
      () => {
        if (cancelled) return;
        setChecks(null);
        setChecksLoaded(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [number, repoPath, remoteUrl]);

  const pr = detail?.pullRequest ?? detailPr;
  if (!open || !pr || !remote) return null;

  const noun = forgeNoun(remote.kind);
  const title = pr.title.trim() || `#${pr.number}`;
  const stateIcon =
    pr.state === 'merged' ? (
      <GitMerge className="mt-0.5 size-4 shrink-0 text-primary" />
    ) : pr.state === 'closed' ? (
      <GitPullRequestClosed className="mt-0.5 size-4 shrink-0 text-faint" />
    ) : (
      <GitPullRequest className="mt-0.5 size-4 shrink-0 text-info" />
    );

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeDetail()}>
      <DialogContent className="flex max-h-[85vh] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-start gap-2">
            {stateIcon}
            <span className="min-w-0 flex-1">
              <span className="text-faint">#{pr.number}</span> {title}
            </span>
          </DialogTitle>
          <DialogDescription>
            {pr.author} wants to merge <span className="font-mono">{pr.sourceBranch || '—'}</span> into{' '}
            <span className="font-mono">{pr.targetBranch || '—'}</span>.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={stateTone(pr.state)}>{STATE_LABELS[pr.state]}</Badge>
            {pr.isDraft && <Badge>Draft</Badge>}
            {detail && <span className="text-xs text-muted">Review: {REVIEW_LABELS[detail.reviewState]}</span>}
            {pr.updatedAt > 0 && <span className="text-xs text-faint">Updated {timeAgo(pr.updatedAt)}</span>}
          </div>

          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">Description</h3>
            {loading && !detail ? (
              <div className="flex items-center gap-2 text-xs text-faint">
                <Spinner className="size-3.5" />
                Loading {noun}…
              </div>
            ) : error ? (
              <p className="text-xs text-danger [overflow-wrap:anywhere]">{error}</p>
            ) : detail?.body.trim() ? (
              <p className="max-h-56 overflow-y-auto whitespace-pre-wrap text-sm text-muted [overflow-wrap:anywhere]">
                {detail.body}
              </p>
            ) : (
              <p className="text-xs text-faint">No description.</p>
            )}
          </section>

          <Separator />

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">Checks</h3>
            {!checksLoaded ? (
              <div className="flex items-center gap-2 text-xs text-faint">
                <Spinner className="size-3.5" />
                Checking…
              </div>
            ) : checks ? (
              <div className="flex flex-col gap-1.5">
                <Badge tone={checkTone(checks.status)}>{CHECK_LABELS[checks.status]}</Badge>
                {checks.entries.map((entry) => (
                  <div key={`${entry.name}-${entry.url ?? ''}`} className="flex items-center gap-2 text-xs">
                    <CheckMark state={entry.state} />
                    {entry.url ? (
                      <button
                        type="button"
                        className="min-w-0 flex-1 truncate text-left text-muted hover:text-foreground"
                        title={entry.name}
                        onClick={() => void openExternal(entry.url as string)}
                      >
                        {entry.name}
                      </button>
                    ) : (
                      <span className="min-w-0 flex-1 truncate text-muted" title={entry.name}>
                        {entry.name}
                      </span>
                    )}
                    <span className="shrink-0 text-faint">{CHECK_LABELS[entry.state]}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-faint">Checks unavailable for this {noun}.</p>
            )}
          </section>

          <Separator />

          <section className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-faint">Commits</h3>
            {commits === null ? (
              <div className="flex items-center gap-2 text-xs text-faint">
                <Spinner className="size-3.5" />
                Loading commits…
              </div>
            ) : commits.length === 0 ? (
              <p className="text-xs text-faint">No commits found.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {commits.map((commit) => (
                  <li key={commit.sha} className="flex min-w-0 items-baseline gap-2 text-xs">
                    <code className="shrink-0 font-mono text-faint">{commit.sha.slice(0, 7)}</code>
                    <span className="min-w-0 flex-1 truncate text-muted" title={commit.message}>
                      {commit.message}
                    </span>
                    <span className="shrink-0 text-faint">
                      {commit.author}
                      {commit.authoredAt > 0 ? ` · ${timeAgo(commit.authoredAt)}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
        <DialogFooter>
          <Button variant="secondary" onClick={closeDetail}>
            Close
          </Button>
          <Button
            variant="secondary"
            disabled={!forgeSupportsReview(remote.kind)}
            onClick={() => {
              closeDetail();
              openReviewStart({
                kind: 'pullRequest',
                label: `#${pr.number} ${title}`,
                pullRequest: {
                  number: pr.number,
                  url: pr.url,
                  baseBranch: pr.targetBranch,
                  sourceBranch: pr.sourceBranch,
                  headSha: pr.headSha,
                },
              });
            }}
          >
            <SearchCheck className="size-3.5 text-primary" />
            Review with agent
          </Button>
          <Button onClick={() => void openExternal(pr.url)}>
            <ExternalLink className="size-3.5" />
            Open in browser
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
