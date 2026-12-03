import type { HttpClient } from '../../ai/types';
import type { ForgeRemote } from '../remote';
import type { ForgeProvider } from '../provider';
import {
  createForgeJsonRequest,
  overallCheckStatus,
  unsupportedIssues,
  pullRequestCheckoutSpec,
  toUnixMillis,
} from '../shared';
import {
  ForgeError,
  type CreatePullRequestInput,
  type ForgeUser,
  type PullRequestCheckEntry,
  type PullRequestChecks,
  type PullRequestCheckState,
  type PullRequestCheckoutSpec,
  type PullRequestCommit,
  type PullRequestDetail,
  type PullRequestDiff,
  type PullRequestInfo,
  type PullRequestReviewState,
  type SubmitReviewResult,
} from '../types';

interface BitbucketServerUser {
  name?: string;
  slug?: string;
  displayName?: string;
  emailAddress?: string;
}

interface BitbucketServerRef {
  id?: string;
  displayId?: string;
  latestCommit?: string;
  repository?: { slug?: string; project?: { key?: string } } | null;
}

interface BitbucketServerPull {
  id: number;
  title?: string;
  description?: string;
  state?: string;
  draft?: boolean;
  open?: boolean;
  createdDate?: number;
  updatedDate?: number;
  author?: { user?: BitbucketServerUser } | null;
  fromRef?: BitbucketServerRef;
  toRef?: BitbucketServerRef;
  reviewers?: Array<{ user?: BitbucketServerUser; approved?: boolean }>;
  links?: { self?: Array<{ href?: string }> };
}

interface BitbucketServerCommit {
  id?: string;
  displayId?: string;
  message?: string;
  authorTimestamp?: number;
  author?: BitbucketServerUser;
}

interface BitbucketServerStatus {
  key?: string;
  name?: string;
  state?: string;
  url?: string;
}

function bitbucketServerMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as {
      errors?: Array<{ message?: string }>;
      message?: string;
    };
    const detail = parsed.errors?.map((entry) => entry.message).filter(Boolean).join('; ');
    return detail || parsed.message || null;
  } catch {
    return null;
  }
}

export function bitbucketServerForgeProvider(
  remote: ForgeRemote,
  http: HttpClient,
): ForgeProvider {
  const apiBase = `${remote.scheme}://${remote.host}/rest/api/1.0`;
  const buildBase = `${remote.scheme}://${remote.host}/rest/build-status/1.0`;
  const projectKey = remote.owner;
  const repoSlug = remote.repo;
  const repoPath = `/projects/${projectKey}/repos/${repoSlug}`;

  const requestJson = createForgeJsonRequest(
    http,
    'bitbucket-server',
    'Bitbucket Server',
    bitbucketServerMessage,
  );
  const request = (
    method: 'GET' | 'POST',
    path: string,
    payload?: unknown,
  ): Promise<unknown> => requestJson(`${apiBase}${path}`, method, payload);

  const mapPull = (pull: BitbucketServerPull): PullRequestInfo => {
    const sourceProject = pull.fromRef?.repository?.project?.key;
    const sourceRepo = pull.fromRef?.repository?.slug;
    const isFromFork =
      !sourceProject ||
      !sourceRepo ||
      sourceProject.toUpperCase() !== projectKey.toUpperCase() ||
      sourceRepo.toLowerCase() !== repoSlug.toLowerCase();
    return {
      number: pull.id,
      title: pull.title ?? `#${pull.id}`,
      author: pull.author?.user?.displayName ?? pull.author?.user?.name ?? 'unknown',
      authorAvatarUrl: null,
      sourceBranch: pull.fromRef?.displayId ?? '',
      targetBranch: pull.toRef?.displayId ?? '',
      url: pull.links?.self?.[0]?.href ?? remote.webUrl,
      state:
        pull.state === 'MERGED'
          ? 'merged'
          : pull.state === 'OPEN' || pull.open === true
            ? 'open'
            : 'closed',
      isDraft: pull.draft === true,
      isFromFork,
      headSha: pull.fromRef?.latestCommit ?? '',
      createdAt: toUnixMillis(pull.createdDate),
      updatedAt: toUnixMillis(pull.updatedDate),
    };
  };

  const mapCommit = (entry: BitbucketServerCommit): PullRequestCommit => ({
    sha: entry.id ?? '',
    message: (entry.message ?? '').split('\n')[0],
    author: entry.author?.displayName ?? entry.author?.name ?? 'unknown',
    authorAvatarUrl: null,
    authoredAt: toUnixMillis(entry.authorTimestamp),
  });

  const mapStatusState = (state: string | undefined): PullRequestCheckState => {
    switch (state) {
      case 'SUCCESSFUL':
        return 'passing';
      case 'FAILED':
        return 'failing';
      default:
        return 'pending';
    }
  };

  const mapReviewState = (pull: BitbucketServerPull): PullRequestReviewState => {
    const reviewers = pull.reviewers ?? [];
    if (reviewers.length === 0) return 'none';
    return reviewers.every((reviewer) => reviewer.approved === true) ? 'approved' : 'pending';
  };

  const headSha = async (number: number): Promise<string | null> => {
    const data = (await request('GET', `${repoPath}/pull-requests/${number}`)) as BitbucketServerPull;
    return data.fromRef?.latestCommit ?? null;
  };

  return {
    kind: 'bitbucket-server',
    label: 'Bitbucket Server',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      const data = (await request(
        'GET',
        `${repoPath}/pull-requests?state=OPEN&order=NEWEST&limit=50`,
      )) as { values?: BitbucketServerPull[] };
      if (!Array.isArray(data.values)) {
        throw new ForgeError(
          'Bitbucket Server returned an unexpected response',
          'bitbucket-server',
        );
      }
      return data.values.map(mapPull);
    },
    async getPullRequest(number: number): Promise<PullRequestDetail> {
      const data = (await request(
        'GET',
        `${repoPath}/pull-requests/${number}`,
      )) as BitbucketServerPull;
      return {
        pullRequest: mapPull(data),
        body: data.description ?? '',
        reviewState: mapReviewState(data),
      };
    },
    async listPullRequestCommits(number: number): Promise<PullRequestCommit[]> {
      const data = (await request(
        'GET',
        `${repoPath}/pull-requests/${number}/commits?limit=100`,
      )) as { values?: BitbucketServerCommit[] };
      if (!Array.isArray(data.values)) {
        throw new ForgeError(
          'Bitbucket Server returned an unexpected response',
          'bitbucket-server',
        );
      }
      return data.values.map(mapCommit);
    },
    async listPullRequestChecks(number: number): Promise<PullRequestChecks | null> {
      try {
        const sha = await headSha(number);
        if (!sha) return null;
        const data = (await requestJson(`${buildBase}/commits/${sha}`, 'GET')) as {
          values?: BitbucketServerStatus[];
        };
        const entries: PullRequestCheckEntry[] = (data.values ?? []).map((status) => ({
          name: status.name ?? status.key ?? 'build',
          state: mapStatusState(status.state),
          url: status.url ?? null,
        }));
        if (entries.length === 0) return null;
        return { status: overallCheckStatus(entries), entries };
      } catch {
        return null;
      }
    },
    supportsIssues: false,
    async listOpenIssues(): Promise<never> {
      return unsupportedIssues('bitbucket-server', 'Bitbucket Server');
    },
    async getIssue(): Promise<never> {
      return unsupportedIssues('bitbucket-server', 'Bitbucket Server');
    },
    async defaultBranch(): Promise<string> {
      const data = (await request('GET', `${repoPath}/default-branch`)) as {
        id?: string;
        displayId?: string;
      };
      if (data.displayId) return data.displayId;
      return (data.id ?? '').replace(/^refs\/heads\//, '') || 'main';
    },
    async authorAvatar(): Promise<string | null> {
      return null;
    },
    async currentUser(): Promise<null> {
      return null;
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const data = (await request('GET', `${repoPath}/permissions/users?limit=100`)) as {
        values?: Array<{ user?: BitbucketServerUser }>;
      };
      if (!Array.isArray(data.values)) return [];
      return data.values
        .map((entry) => entry.user)
        .filter((user): user is BitbucketServerUser => Boolean(user?.name))
        .map((user) => ({
          id: user.name as string,
          username: user.name as string,
          name: user.displayName ?? (user.name as string),
          avatarUrl: null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const data = (await request('POST', `${repoPath}/pull-requests`, {
        title: input.title,
        description: input.body,
        fromRef: { id: `refs/heads/${input.sourceBranch}` },
        toRef: { id: `refs/heads/${input.targetBranch}` },
        ...(input.draft ? { draft: true } : {}),
        ...(input.reviewerIds?.length
          ? { reviewers: input.reviewerIds.map((name) => ({ name })) }
          : {}),
      })) as BitbucketServerPull;
      return mapPull(data);
    },
    async pullRequestDiff(): Promise<PullRequestDiff> {
      throw new ForgeError('Agent reviews are not available for Bitbucket Server yet', 'bitbucket-server');
    },
    async submitReview(): Promise<SubmitReviewResult> {
      throw new ForgeError('Agent reviews are not available for Bitbucket Server yet', 'bitbucket-server');
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('bitbucket-server', pr);
    },
  };
}
