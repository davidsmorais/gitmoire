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

interface GiteaFile {
  filename?: string;
  previous_filename?: string | null;
  additions?: number;
  deletions?: number;
  changes?: number;
  status?: string;
}

interface GiteaStatus {
  context?: string;
  description?: string;
  state?: string;
  target_url?: string;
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

export function giteaForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider {
  const repoPath = `${remote.owner}/${remote.repo}`;
  const bases = [giteaApiBase(remote.scheme, remote.host)];
  if (remote.scheme === 'https' && remote.host.split(':')[0] !== 'codeberg.org') {
    bases.push(giteaApiBase('http', remote.host));
  }
  const baseIndex = () => Math.min(workingBaseByHost.get(remote.host) ?? 0, bases.length - 1);

  const requestJson = createForgeJsonRequest(http, 'gitea', 'Gitea', giteaMessage);

  const request = async (method: 'GET' | 'POST', path: string, payload?: unknown): Promise<unknown> => {
    const index = baseIndex();
    try {
      return await requestJson(`${bases[index]}${path}`, method, payload);
    } catch (error) {
      if (error instanceof ForgeError || method !== 'GET' || index + 1 >= bases.length) throw error;
      const result = await requestJson(`${bases[index + 1]}${path}`, method, payload);
      workingBaseByHost.set(remote.host, index + 1);
      return result;
    }
  };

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
      isDraft: pull.draft === true,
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

  const mapStatusState = (state: string | undefined): PullRequestCheckState => {
    switch (state) {
      case 'success':
        return 'passing';
      case 'error':
      case 'failure':
        return 'failing';
      default:
        return 'pending';
    }
  };

  const mapReviewState = (pull: GiteaPull): PullRequestReviewState =>
    pull.requested_reviewers && pull.requested_reviewers.length > 0 ? 'pending' : 'none';

  const listOpenPullsPaged = async (): Promise<GiteaPull[]> => {
    const out: GiteaPull[] = [];
    const limit = 50;
    const maxPages = 10;
    for (let page = 1; page <= maxPages; page += 1) {
      const data = (await request(
        'GET',
        `/repos/${repoPath}/pulls?state=open&sort=recentupdate&page=${page}&limit=${limit}`,
      )) as GiteaPull[];
      if (!Array.isArray(data)) {
        throw new ForgeError('Gitea returned an unexpected response', 'gitea');
      }
      if (data.length === 0) break;
      out.push(...data);
      if (data.length < limit) break;
    }
    return out;
  };

  return {
    kind: 'gitea',
    label: 'Gitea',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      return (await listOpenPullsPaged()).map(mapPull);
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
      const data = (await request(
        'GET',
        `/repos/${repoPath}/pulls/${number}/commits?limit=100`,
      )) as GiteaCommit[];
      if (!Array.isArray(data)) throw new ForgeError('Gitea returned an unexpected response', 'gitea');
      return data.map(mapCommit);
    },
    async pullRequestDiff(number: number): Promise<PullRequestDiff> {
      const pull = (await request('GET', `/repos/${repoPath}/pulls/${number}`)) as GiteaPull;
      const base = pull.base?.sha;
      const head = pull.head?.sha;
      if (!base || !head) {
        throw new ForgeError('Gitea pull request is missing base or head commit', 'gitea');
      }
      const data = (await request('GET', `/repos/${repoPath}/compare/${base}...${head}`)) as {
        files?: GiteaFile[];
      };
      const files = Array.isArray(data.files) ? data.files : [];
      return {
        headSha: head,
        files: files
          .filter((file) => file.filename)
          .map((file) =>
            makeReviewFile({
              path: file.filename as string,
              oldPath: file.previous_filename ?? null,
              patch: (file as GiteaFile & { patch?: string }).patch ?? '',
              additions: file.additions,
              deletions: file.deletions,
              binary: file.status === 'added' && !file.changes,
            }),
          ),
        ...(files.length >= 100 ? { truncatedFiles: 100 } : {}),
      };
    },
    async submitReview(input: SubmitReviewInput): Promise<SubmitReviewResult> {
      if (!input.body.trim() && input.comments.length === 0) {
        throw new ForgeError('Nothing to post: add a summary or at least one finding', 'gitea');
      }
      if (input.comments.length > 0) {
        throw new ForgeError('Inline review comments are not supported for Gitea yet', 'gitea');
      }
      const data = (await request('POST', `/repos/${repoPath}/pulls/${input.number}/reviews`, {
        event: 'COMMENT',
        body: input.body,
        ...(input.headSha ? { commit_id: input.headSha } : {}),
      })) as { html_url?: string };
      return {
        url: data.html_url ?? null,
        inline: 0,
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
        const data = (await request('GET', `/repos/${repoPath}/commits/${sha}/statuses`)) as GiteaStatus[];
        if (!Array.isArray(data)) return null;
        const entries: PullRequestCheckEntry[] = data.map((status) => ({
          name: status.context ?? status.description ?? 'status',
          state: mapStatusState(status.state),
          url: status.target_url ?? null,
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
      const data = (await request('GET', `/repos/${repoPath}/commits/${sha}`)) as {
        author?: { avatar_url?: string | null } | null;
      };
      return data.author?.avatar_url ?? null;
    },
    async currentUser(): Promise<ForgeUser | null> {
      try {
        const data = (await request('GET', '/user')) as GiteaUser;
        if (!data.login) return null;
        return {
          id: data.id !== undefined ? String(data.id) : data.login,
          username: data.login,
          name: data.full_name ?? data.login,
          avatarUrl: data.avatar_url ?? null,
        };
      } catch {
        return null;
      }
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const data = (await request(
        'GET',
        `/repos/${repoPath}/collaborators?limit=100&page=1`,
      )) as GiteaUser[];
      if (!Array.isArray(data)) return [];
      return data
        .filter((user) => user.login)
        .map((user) => ({
          id: user.id !== undefined ? String(user.id) : (user.login as string),
          username: user.login as string,
          name: user.full_name ?? (user.login as string),
          avatarUrl: user.avatar_url ?? null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const reviewers = (input.reviewerIds ?? []).filter(Boolean);
      const data = (await request('POST', `/repos/${repoPath}/pulls`, {
        title: input.title,
        head: input.sourceBranch,
        base: input.targetBranch,
        body: input.body,
        draft: input.draft,
        ...(reviewers.length ? { reviewers } : {}),
      })) as GiteaPull;
      return mapPull(data);
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('gitea', pr);
    },
  };
}