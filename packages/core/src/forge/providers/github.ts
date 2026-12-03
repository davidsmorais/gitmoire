import type { HttpClient } from '../../ai/types';
import { makeReviewFile } from '../../ai/review';
import type { ForgeRemote } from '../remote';
import type { ForgeProvider } from '../provider';
import { createForgeJsonRequest, overallCheckStatus, pullRequestCheckoutSpec, toUnix } from '../shared';
import {
  ForgeError,
  type CreatePullRequestInput,
  type ForgeUser,
  type IssueDetail,
  type IssueInfo,
  type PullRequestCheckEntry,
  type PullRequestChecks,
  type PullRequestCheckState,
  type PullRequestCheckoutSpec,
  type PullRequestCommit,
  type PullRequestDetail,
  type PullRequestDiff,
  type PullRequestInfo,
  type PullRequestReviewState,
  type SubmitReviewInput,
  type SubmitReviewResult,
} from '../types';

interface GithubUser {
  login?: string;
  avatar_url?: string;
}

interface GithubRef {
  ref?: string;
  sha?: string;
  repo?: { full_name?: string } | null;
}

interface GithubPull {
  number: number;
  title?: string;
  html_url?: string;
  state?: string;
  draft?: boolean;
  merged_at?: string | null;
  created_at?: string;
  updated_at?: string;
  body?: string | null;
  user?: GithubUser | null;
  head?: GithubRef;
  base?: GithubRef;
  requested_reviewers?: GithubUser[] | null;
}

interface GithubIssue {
  number: number;
  title?: string;
  html_url?: string;
  state?: string;
  body?: string | null;
  comments?: number;
  created_at?: string;
  updated_at?: string;
  user?: GithubUser | null;
  labels?: Array<{ name?: string } | string>;
  assignees?: GithubUser[] | null;
  assignee?: GithubUser | null;
  pull_request?: unknown;
}

interface GithubCommit {
  sha?: string;
  commit?: { message?: string; author?: { name?: string; date?: string } | null } | null;
  author?: GithubUser | null;
}

interface GithubFile {
  filename?: string;
  previous_filename?: string | null;
  additions?: number;
  deletions?: number;
  patch?: string;
  status?: string;
}

interface GithubCheckRun {
  name?: string;
  status?: string;
  conclusion?: string | null;
  details_url?: string | null;
  html_url?: string | null;
}

export function githubApiBase(host: string): string {
  const hostname = host.split(':')[0];
  return hostname === 'github.com' ? 'https://api.github.com' : `https://${host}/api/v3`;
}

interface GithubErrorEntry {
  message?: string;
  resource?: string;
  field?: string;
  code?: string;
}

function githubErrorDetail(entry: GithubErrorEntry | string): string {
  if (typeof entry === 'string') return entry;
  if (entry.message) return entry.message;
  const parts = [entry.resource, entry.field, entry.code].filter(Boolean).join(' ');
  if (!parts) return '';
  if (entry.field === 'head' && entry.code === 'invalid') {
    return `${parts} — the source branch does not exist on this remote (is it pushed there?)`;
  }
  return parts;
}

function githubMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as {
      message?: string;
      errors?: Array<GithubErrorEntry | string>;
    };
    const detail = parsed.errors?.map(githubErrorDetail).filter(Boolean).join('; ');
    if (parsed.message && detail) return `${parsed.message}: ${detail}`;
    return detail || parsed.message || null;
  } catch {
    return null;
  }
}

export function githubForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider {
  const apiBase = githubApiBase(remote.host);
  const repoPath = `${remote.owner}/${remote.repo}`;

  const requestJson = createForgeJsonRequest(http, 'github', 'GitHub', githubMessage);
  const request = (method: 'GET' | 'POST', path: string, payload?: unknown): Promise<unknown> =>
    requestJson(`${apiBase}${path}`, method, payload);

  const mapPull = (pull: GithubPull): PullRequestInfo => {
    const headRepo = pull.head?.repo?.full_name ?? null;
    return {
      number: pull.number,
      title: pull.title ?? `#${pull.number}`,
      author: pull.user?.login ?? 'unknown',
      authorAvatarUrl: pull.user?.avatar_url ?? null,
      sourceBranch: pull.head?.ref ?? '',
      targetBranch: pull.base?.ref ?? '',
      url: pull.html_url ?? remote.webUrl,
      state: pull.merged_at ? 'merged' : pull.state === 'closed' ? 'closed' : 'open',
      isDraft: pull.draft === true,
      isFromFork: headRepo === null || headRepo.toLowerCase() !== repoPath.toLowerCase(),
      headSha: pull.head?.sha ?? '',
      createdAt: toUnix(pull.created_at),
      updatedAt: toUnix(pull.updated_at),
    };
  };

  const mapIssue = (issue: GithubIssue): IssueInfo => ({
    number: issue.number,
    title: issue.title ?? `#${issue.number}`,
    author: issue.user?.login ?? 'unknown',
    authorAvatarUrl: issue.user?.avatar_url ?? null,
    url: issue.html_url ?? remote.webUrl,
    state: issue.state === 'closed' ? 'closed' : 'open',
    labels: (issue.labels ?? [])
      .map((label) => (typeof label === 'string' ? label : label.name ?? ''))
      .filter(Boolean),
    assignees: [...(issue.assignees ?? []), ...(issue.assignee ? [issue.assignee] : [])]
      .map((user) => user.login ?? '')
      .filter(Boolean)
      .filter((login, index, all) => all.indexOf(login) === index),
    commentCount: issue.comments ?? 0,
    createdAt: toUnix(issue.created_at),
    updatedAt: toUnix(issue.updated_at),
  });

  const mapCommit = (entry: GithubCommit): PullRequestCommit => ({
    sha: entry.sha ?? '',
    message: (entry.commit?.message ?? '').split('\n')[0],
    author: entry.commit?.author?.name ?? entry.author?.login ?? 'unknown',
    authorAvatarUrl: entry.author?.avatar_url ?? null,
    authoredAt: toUnix(entry.commit?.author?.date),
  });

  const mapCheckState = (run: GithubCheckRun): PullRequestCheckState => {
    if (run.status !== 'completed') return 'pending';
    switch (run.conclusion) {
      case 'success':
      case 'neutral':
      case 'skipped':
        return 'passing';
      case 'failure':
      case 'timed_out':
      case 'cancelled':
      case 'action_required':
      case 'stale':
        return 'failing';
      default:
        return 'pending';
    }
  };

  const mapReviewState = (pull: GithubPull): PullRequestReviewState =>
    pull.requested_reviewers && pull.requested_reviewers.length > 0 ? 'pending' : 'none';

  return {
    kind: 'github',
    label: 'GitHub',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      const data = (await request(
        'GET',
        `/repos/${repoPath}/pulls?state=open&sort=updated&direction=desc&per_page=50`,
      )) as GithubPull[];
      if (!Array.isArray(data)) throw new ForgeError('GitHub returned an unexpected response', 'github');
      return data.map(mapPull);
    },
    async getPullRequest(number: number): Promise<PullRequestDetail> {
      const data = (await request('GET', `/repos/${repoPath}/pulls/${number}`)) as GithubPull;
      return {
        pullRequest: mapPull(data),
        body: data.body ?? '',
        reviewState: mapReviewState(data),
      };
    },
    async listPullRequestCommits(number: number): Promise<PullRequestCommit[]> {
      const data = (await request(
        'GET',
        `/repos/${repoPath}/pulls/${number}/commits?per_page=100`,
      )) as GithubCommit[];
      if (!Array.isArray(data)) throw new ForgeError('GitHub returned an unexpected response', 'github');
      return data.map(mapCommit);
    },
    async pullRequestDiff(number: number): Promise<PullRequestDiff> {
      const [pull, files] = await Promise.all([
        request('GET', `/repos/${repoPath}/pulls/${number}`) as Promise<GithubPull>,
        request(
          'GET',
          `/repos/${repoPath}/pulls/${number}/files?per_page=100`,
        ) as Promise<GithubFile[]>,
      ]);
      if (!Array.isArray(files)) throw new ForgeError('GitHub returned an unexpected response', 'github');
      return {
        headSha: pull.head?.sha ?? '',
        files: files
          .filter((file) => file.filename)
          .map((file) =>
            makeReviewFile({
              path: file.filename as string,
              oldPath: file.previous_filename ?? null,
              patch: file.patch ?? '',
              additions: file.additions,
              deletions: file.deletions,
              binary: !file.patch,
            }),
          ),
        ...(files.length >= 100 ? { truncatedFiles: 100 } : {}),
      };
    },
    async submitReview(input: SubmitReviewInput): Promise<SubmitReviewResult> {
      const comments = input.comments.map((comment) => {
        const start = comment.startLine && comment.startLine !== comment.endLine ? comment.startLine : null;
        return {
          path: comment.path,
          line: comment.endLine,
          side: comment.side === 'old' ? 'LEFT' : 'RIGHT',
          ...(start ? { start_line: start, start_side: comment.side === 'old' ? 'LEFT' : 'RIGHT' } : {}),
          body: comment.body,
        };
      });
      if (!input.body.trim() && comments.length === 0) {
        throw new ForgeError('Nothing to post: add a summary or at least one finding', 'github');
      }
      const data = (await request('POST', `/repos/${repoPath}/pulls/${input.number}/reviews`, {
        event: 'COMMENT',
        body: input.body,
        ...(input.headSha ? { commit_id: input.headSha } : {}),
        ...(comments.length > 0 ? { comments } : {}),
      })) as { html_url?: string };
      return {
        url: data.html_url ?? null,
        inline: comments.length,
        summary: input.body.trim().length > 0,
        failed: 0,
        errors: [],
      };
    },
    async listPullRequestChecks(number: number): Promise<PullRequestChecks | null> {
      try {
        const pull = (await request('GET', `/repos/${repoPath}/pulls/${number}`)) as GithubPull;
        const sha = pull.head?.sha;
        if (!sha) return null;
        const data = (await request('GET', `/repos/${repoPath}/commits/${sha}/check-runs`)) as {
          check_runs?: GithubCheckRun[];
        };
        const entries: PullRequestCheckEntry[] = (data.check_runs ?? []).map((run) => ({
          name: run.name ?? 'check',
          state: mapCheckState(run),
          url: run.details_url ?? run.html_url ?? null,
        }));
        if (entries.length === 0) return null;
        return { status: overallCheckStatus(entries), entries };
      } catch {
        return null;
      }
    },
    supportsIssues: true,
    async listOpenIssues(): Promise<IssueInfo[]> {
      const data = (await request(
        'GET',
        `/repos/${repoPath}/issues?state=open&sort=updated&direction=desc&per_page=50`,
      )) as GithubIssue[];
      if (!Array.isArray(data)) throw new ForgeError('GitHub returned an unexpected response', 'github');
      // The issues endpoint also returns pull requests; drop them.
      return data.filter((issue) => !issue.pull_request).map(mapIssue);
    },
    async getIssue(number: number): Promise<IssueDetail> {
      const data = (await request('GET', `/repos/${repoPath}/issues/${number}`)) as GithubIssue;
      return { issue: mapIssue(data), body: data.body ?? '' };
    },
    async defaultBranch(): Promise<string> {
      const data = (await request('GET', `/repos/${repoPath}`)) as { default_branch?: string };
      return data.default_branch ?? 'main';
    },
    async authorAvatar({ sha }): Promise<string | null> {
      const data = (await request('GET', `/repos/${repoPath}/commits/${sha}`)) as {
        author?: { avatar_url?: string | null } | null;
      };
      return data.author?.avatar_url ?? null;
    },
    async currentUser(): Promise<ForgeUser | null> {
      try {
        const data = (await request('GET', '/user')) as {
          login?: string;
          name?: string | null;
          avatar_url?: string | null;
        };
        if (!data.login) return null;
        return {
          id: data.login,
          username: data.login,
          name: data.name ?? data.login,
          avatarUrl: data.avatar_url ?? null,
        };
      } catch {
        return null;
      }
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const data = (await request(
        'GET',
        `/repos/${repoPath}/collaborators?per_page=100`,
      )) as Array<{ login?: string; name?: string | null; avatar_url?: string }>;
      if (!Array.isArray(data)) return [];
      return data
        .filter((user) => user.login)
        .map((user) => ({
          id: user.login as string,
          username: user.login as string,
          name: user.name ?? (user.login as string),
          avatarUrl: user.avatar_url ?? null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const data = (await request('POST', `/repos/${repoPath}/pulls`, {
        title: input.title,
        head: input.sourceBranch,
        base: input.targetBranch,
        body: input.body,
        draft: input.draft,
      })) as GithubPull;
      const pr = mapPull(data);
      if (input.reviewerIds?.length) {
        try {
          await request('POST', `/repos/${repoPath}/pulls/${pr.number}/requested_reviewers`, {
            reviewers: input.reviewerIds,
          });
        } catch {
          return pr;
        }
      }
      return pr;
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('github', pr);
    },
  };
}
