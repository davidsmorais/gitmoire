import type { HttpClient, HttpResponse } from '../../ai/types';
import {
  makeReviewFile,
  parseUnifiedPatch,
  reviewDiffFilesFromUnifiedPatch,
  type ReviewDiffFile,
} from '../../ai/review';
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

interface GiteaUser {
  id?: number;
  login?: string;
  full_name?: string;
  avatar_url?: string;
}

interface GiteaRef {
  ref?: string;
  sha?: string;
  repo?: { full_name?: string } | null;
}

interface GiteaPull {
  number: number;
  title?: string;
  html_url?: string;
  state?: string;
  draft?: boolean;
  merged?: boolean;
  merged_at?: string | null;
  created_at?: string;
  updated_at?: string;
  body?: string | null;
  user?: GiteaUser | null;
  head?: GiteaRef;
  base?: GiteaRef;
  requested_reviewers?: GiteaUser[] | null;
}

interface GiteaIssue {
  number: number;
  title?: string;
  html_url?: string;
  state?: string;
  body?: string | null;
  comments?: number;
  created_at?: string;
  updated_at?: string;
  user?: GiteaUser | null;
  labels?: Array<{ name?: string } | string>;
  assignees?: GiteaUser[] | null;
  pull_request?: unknown;
}

interface GiteaCommit {
  sha?: string;
  commit?: { message?: string; author?: { name?: string; date?: string } | null } | null;
  author?: GiteaUser | null;
}

export interface GiteaCombinedCommitStatus {
  statuses?: Array<{
    context?: string;
    description?: string;
    status?: string;
    target_url?: string;
  }> | null;
}

function giteaEmptyPatchFile(input: {
  path: string;
  oldPath?: string | null;
  binary?: boolean;
}): ReviewDiffFile {
  const binary = input.binary === true;
  return {
    ...makeReviewFile({ path: input.path, oldPath: input.oldPath, patch: ' ', binary }),
    patch: '',
    additions: 0,
    deletions: 0,
    binary,
  };
}

function giteaMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { message?: string; error?: string };
    return parsed.message ?? parsed.error ?? null;
  } catch {
    return null;
  }
}

const workingBaseByHost = new Map<string, number>();

export function giteaApiBase(scheme: string, host: string): string {
  return `${scheme}://${host}/api/v1`;
}

export function giteaLoopbackHost(host: string): boolean {
  let bare = host.split(':')[0]?.toLowerCase() ?? host.toLowerCase();
  if (bare.startsWith('[') && bare.endsWith(']')) bare = bare.slice(1, -1);
  return bare === 'localhost' || bare === '127.0.0.1' || bare === '::1';
}

export function giteaProbeSchemes(
  host: string,
  preferredScheme: 'http' | 'https' = 'https',
): Array<'https' | 'http'> {
  if (preferredScheme === 'http') return ['http'];
  if (giteaLoopbackHost(host)) return ['https', 'http'];
  return ['https'];
}

export function giteaDraftTitle(title: string, draft: boolean): string {
  if (!draft) return title;
  const trimmed = title.trimStart();
  if (/^wip:\s/i.test(trimmed)) return title;
  return `WIP: ${title}`;
}

export function giteaPullIsDraft(pull: { draft?: boolean; title?: string }): boolean {
  if (pull.draft === true) return true;
  return /^wip:\s/i.test((pull.title ?? '').trimStart());
}

export function mapGiteaCommitCheckStatus(status: string | undefined): PullRequestCheckState {
  switch (status) {
    case 'success':
      return 'passing';
    case 'failure':
    case 'error':
      return 'failing';
    case 'warning':
    case 'skipped':
      return 'passing';
    default:
      return 'pending';
  }
}

export function giteaCheckEntriesFromCombined(data: GiteaCombinedCommitStatus): PullRequestCheckEntry[] {
  const statuses = data.statuses ?? [];
  return statuses.map((entry) => ({
    name: entry.context ?? entry.description ?? 'status',
    state: mapGiteaCommitCheckStatus(entry.status),
    url: entry.target_url ?? null,
  }));
}

export async function giteaAccumulatePages<T>(
  loadPage: (page: number) => Promise<T[]>,
  maxPages = 20,
): Promise<T[]> {
  const out: T[] = [];
  let firstLen: number | null = null;
  for (let page = 1; page <= maxPages; page += 1) {
    const batch = await loadPage(page);
    if (batch.length === 0) break;
    if (firstLen === null) firstLen = batch.length;
    out.push(...batch);
    if (batch.length < firstLen) break;
  }
  return out;
}

export function giteaStripTrailingNewline(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n');
  if (normalized.endsWith('\n')) return normalized.slice(0, -1);
  return normalized;
}

export function giteaReviewCommentBody(comment: {
  body: string;
  startLine: number | null;
  endLine: number;
}): string {
  const start = comment.startLine && comment.startLine !== comment.endLine ? comment.startLine : null;
  if (!start) return comment.body;
  const prefix = `Lines ${start}-${comment.endLine}: `;
  if (comment.body.startsWith(prefix)) return comment.body;
  return `${prefix}${comment.body}`;
}

export function giteaReviewFilesFromPullDiff(text: string): ReviewDiffFile[] {
  const normalized = giteaStripTrailingNewline(text);
  if (!normalized) return [];
  const parts = normalized.split(/\n(?=diff --git )/).filter(Boolean);
  const files: ReviewDiffFile[] = [];
  for (const part of parts) {
    const segment = part.startsWith('diff --git') ? part : `diff --git ${part}`;
    const beforeCount = files.length;
    if (/\nBinary files .+ differ/.test(segment) || /\nGIT binary patch/.test(segment)) {
      const header = segment.match(/^diff --git a\/(.+?) b\/(.+)$/m);
      if (header) {
        files.push(giteaEmptyPatchFile({ path: header[2], oldPath: header[1], binary: true }));
      }
      continue;
    }
    const parsed = reviewDiffFilesFromUnifiedPatch(segment);
    if (parsed.length > 0) {
      files.push(...parsed);
      continue;
    }
    const legacy = parseUnifiedPatch(segment);
    for (const file of legacy) {
      if (!file.path) continue;
      if (file.hunks.length === 0) {
        files.push(giteaEmptyPatchFile({ path: file.path, oldPath: file.oldPath }));
        continue;
      }
      const body = file.hunks
        .map((hunk) =>
          [
            hunk.header,
            ...hunk.lines.map((line) =>
              `${line.kind === 'addition' ? '+' : line.kind === 'deletion' ? '-' : line.kind === 'meta' ? '\\' : ' '}${line.content}`,
            ),
          ].join('\n'),
        )
        .join('\n');
      files.push(
        makeReviewFile({
          path: file.path,
          oldPath: file.oldPath,
          patch: body,
          binary: false,
        }),
      );
    }
    if (files.length === beforeCount) {
      const header = segment.match(/^diff --git a\/(.+?) b\/(.+)$/m);
      if (header) {
        let path = header[2];
        let oldPath: string | null = header[1];
        const renameFrom = segment.match(/^rename from (.+)$/m);
        const renameTo = segment.match(/^rename to (.+)$/m);
        if (renameFrom && renameTo) {
          oldPath = renameFrom[1];
          path = renameTo[1];
        }
        if (oldPath === path) oldPath = null;
        files.push(giteaEmptyPatchFile({ path, oldPath }));
      }
    }
  }
  return files;
}

export function giteaForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider {
  const repoPath = `${remote.owner}/${remote.repo}`;

  const schemeBases = (): string[] => {
    const preferred = remote.scheme === 'http' ? 'http' : 'https';
    return giteaProbeSchemes(remote.host, preferred).map((scheme) =>
      giteaApiBase(scheme, remote.host),
    );
  };

  const baseIndex = () => Math.min(workingBaseByHost.get(remote.host) ?? 0, schemeBases().length - 1);

  const requestJson = createForgeJsonRequest(http, 'gitea', 'Gitea', giteaMessage);

  const request = async (method: 'GET' | 'POST', path: string, payload?: unknown): Promise<unknown> => {
    const bases = schemeBases();
    const start = baseIndex();
    for (let index = start; index < bases.length; index += 1) {
      try {
        const result = await requestJson(`${bases[index]}${path}`, method, payload);
        workingBaseByHost.set(remote.host, index);
        return result;
      } catch (error) {
        if (error instanceof ForgeError) throw error;
        if (index + 1 < bases.length) continue;
        throw error;
      }
    }
    throw new ForgeError('Gitea request failed', 'gitea');
  };

  const requestText = async (path: string): Promise<string> => {
    const bases = schemeBases();
    const start = baseIndex();
    for (let index = start; index < bases.length; index += 1) {
      let res: HttpResponse;
      try {
        res = await http({ url: `${bases[index]}${path}`, method: 'GET', headers: {} });
      } catch (error) {
        if (index + 1 < bases.length) continue;
        throw error;
      }
      workingBaseByHost.set(remote.host, index);
      if (res.status >= 200 && res.status < 300) return res.body;
      const detail = giteaMessage(res.body);
      throw new ForgeError(
        `Gitea request failed (${res.status})${detail ? `: ${detail}` : ''}`,
        'gitea',
        res.status,
      );
    }
    throw new ForgeError('Gitea request failed', 'gitea');
  };

  const fetchAllPages = async <T>(pathForPage: (page: number, limit: number) => string): Promise<T[]> =>
    giteaAccumulatePages(async (page) => {
      const limit = 50;
      const data = (await request('GET', pathForPage(page, limit))) as T[];
      if (!Array.isArray(data)) {
        throw new ForgeError('Gitea returned an unexpected response', 'gitea');
      }
      return data;
    });

  const mapPull = (pull: GiteaPull): PullRequestInfo => {
    const headRepo = pull.head?.repo?.full_name ?? null;
    const merged = pull.merged === true || Boolean(pull.merged_at);
    return {
      number: pull.number,
      title: pull.title ?? `#${pull.number}`,
      author: pull.user?.login ?? 'unknown',
      authorAvatarUrl: pull.user?.avatar_url ?? null,
      sourceBranch: pull.head?.ref ?? '',
      targetBranch: pull.base?.ref ?? '',
      url: pull.html_url ?? remote.webUrl,
      state: merged ? 'merged' : pull.state === 'closed' ? 'closed' : 'open',
      isDraft: giteaPullIsDraft(pull),
      isFromFork: headRepo === null || headRepo.toLowerCase() !== repoPath.toLowerCase(),
      headSha: pull.head?.sha ?? '',
      createdAt: toUnix(pull.created_at),
      updatedAt: toUnix(pull.updated_at),
    };
  };

  const mapIssue = (issue: GiteaIssue): IssueInfo => ({
    number: issue.number,
    title: issue.title ?? `#${issue.number}`,
    author: issue.user?.login ?? 'unknown',
    authorAvatarUrl: issue.user?.avatar_url ?? null,
    url: issue.html_url ?? remote.webUrl,
    state: issue.state === 'closed' ? 'closed' : 'open',
    labels: (issue.labels ?? [])
      .map((label) => (typeof label === 'string' ? label : label.name ?? ''))
      .filter(Boolean),
    assignees: (issue.assignees ?? [])
      .map((user) => user.login ?? '')
      .filter(Boolean)
      .filter((login, index, all) => all.indexOf(login) === index),
    commentCount: issue.comments ?? 0,
    createdAt: toUnix(issue.created_at),
    updatedAt: toUnix(issue.updated_at),
  });

  const mapCommit = (entry: GiteaCommit): PullRequestCommit => ({
    sha: entry.sha ?? '',
    message: (entry.commit?.message ?? '').split('\n')[0],
    author: entry.commit?.author?.name ?? entry.author?.login ?? 'unknown',
    authorAvatarUrl: entry.author?.avatar_url ?? null,
    authoredAt: toUnix(entry.commit?.author?.date),
  });

  const mapReviewState = (pull: GiteaPull): PullRequestReviewState =>
    pull.requested_reviewers && pull.requested_reviewers.length > 0 ? 'pending' : 'none';

  return {
    kind: 'gitea',
    label: 'Gitea',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      const pulls = await fetchAllPages<GiteaPull>((page, limit) =>
        `/repos/${repoPath}/pulls?state=open&sort=recentupdate&page=${page}&limit=${limit}`,
      );
      return pulls.map(mapPull);
    },
    async getPullRequest(number: number): Promise<PullRequestDetail> {
      const data = (await request('GET', `/repos/${repoPath}/pulls/${number}`)) as GiteaPull;
      return {
        pullRequest: mapPull(data),
        body: data.body ?? '',
        reviewState: mapReviewState(data),
      };
    },
    async listPullRequestCommits(number: number): Promise<PullRequestCommit[]> {
      const data = await fetchAllPages<GiteaCommit>((page, limit) =>
        `/repos/${repoPath}/pulls/${number}/commits?page=${page}&limit=${limit}`,
      );
      return data.map(mapCommit);
    },
    async pullRequestDiff(number: number): Promise<PullRequestDiff> {
      const pull = (await request('GET', `/repos/${repoPath}/pulls/${number}`)) as GiteaPull;
      const head = pull.head?.sha ?? '';
      const diffText = await requestText(`/repos/${repoPath}/pulls/${number}.diff`);
      const files = giteaReviewFilesFromPullDiff(diffText);
      return { headSha: head, files };
    },
    async submitReview(input: SubmitReviewInput): Promise<SubmitReviewResult> {
      if (!input.body.trim() && input.comments.length === 0) {
        throw new ForgeError('Nothing to post: add a summary or at least one finding', 'gitea');
      }
      const comments = input.comments.map((comment) => {
        const body = giteaReviewCommentBody(comment);
        const line = comment.endLine;
        if (comment.side === 'new') {
          return { path: comment.path, body, new_position: line };
        }
        return { path: comment.path, body, old_position: line };
      });
      await request('POST', `/repos/${repoPath}/pulls/${input.number}/reviews`, {
        event: 'COMMENT',
        body: input.body,
        ...(input.headSha ? { commit_id: input.headSha } : {}),
        ...(comments.length > 0 ? { comments } : {}),
      });
      return {
        url: null,
        inline: comments.length,
        summary: input.body.trim().length > 0,
        failed: 0,
        errors: [],
      };
    },
    async listPullRequestChecks(number: number): Promise<PullRequestChecks | null> {
      try {
        const pull = (await request('GET', `/repos/${repoPath}/pulls/${number}`)) as GiteaPull;
        const sha = pull.head?.sha;
        if (!sha) return null;
        const limit = 50;
        const statusRows = await giteaAccumulatePages(async (page) => {
          const data = (await request(
            'GET',
            `/repos/${repoPath}/commits/${sha}/status?page=${page}&limit=${limit}`,
          )) as GiteaCombinedCommitStatus;
          return data.statuses ?? [];
        });
        const entries = giteaCheckEntriesFromCombined({ statuses: statusRows });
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
        `/repos/${repoPath}/issues?state=open&type=issues&page=1&limit=50`,
      )) as GiteaIssue[];
      if (!Array.isArray(data)) throw new ForgeError('Gitea returned an unexpected response', 'gitea');
      return data.filter((issue) => !issue.pull_request).map(mapIssue);
    },
    async getIssue(number: number): Promise<IssueDetail> {
      const data = (await request('GET', `/repos/${repoPath}/issues/${number}`)) as GiteaIssue;
      return { issue: mapIssue(data), body: data.body ?? '' };
    },
    async defaultBranch(): Promise<string> {
      const data = (await request('GET', `/repos/${repoPath}`)) as { default_branch?: string };
      return data.default_branch ?? 'main';
    },
    async authorAvatar({ sha }): Promise<string | null> {
      const data = (await request('GET', `/repos/${repoPath}/git/commits/${sha}`)) as {
        author?: { avatar_url?: string | null } | null;
      };
      return data.author?.avatar_url ?? null;
    },
    async currentUser(): Promise<ForgeUser | null> {
      try {
        const data = (await request('GET', '/user')) as GiteaUser;
        if (!data.login) return null;
        return {
          id: data.login,
          username: data.login,
          name: data.full_name ?? data.login,
          avatarUrl: data.avatar_url ?? null,
        };
      } catch {
        return null;
      }
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const data = (await request('GET', `/repos/${repoPath}/reviewers`)) as GiteaUser[];
      if (!Array.isArray(data)) {
        throw new ForgeError('Gitea returned an unexpected response', 'gitea');
      }
      return data
        .filter((user) => user.login)
        .map((user) => ({
          id: user.login as string,
          username: user.login as string,
          name: user.full_name ?? (user.login as string),
          avatarUrl: user.avatar_url ?? null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const reviewers = (input.reviewerIds ?? []).filter(Boolean);
      const data = (await request('POST', `/repos/${repoPath}/pulls`, {
        title: giteaDraftTitle(input.title, input.draft),
        head: input.sourceBranch,
        base: input.targetBranch,
        body: input.body,
      })) as GiteaPull;
      const pr = mapPull(data);
      if (reviewers.length) {
        try {
          await request('POST', `/repos/${repoPath}/pulls/${pr.number}/requested_reviewers`, {
            reviewers,
          });
        } catch {
          return pr;
        }
      }
      return pr;
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('gitea', pr);
    },
  };
}
