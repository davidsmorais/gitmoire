import type { HttpClient } from '../../ai/types';
import type { ForgeRemote } from '../remote';
import type { ForgeProvider } from '../provider';
import { createForgeJsonRequest, overallCheckStatus, pullRequestCheckoutSpec, toUnix, unsupportedIssues } from '../shared';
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

interface AzureUser {
  id?: string;
  displayName?: string;
  uniqueName?: string;
  imageUrl?: string;
}

interface AzurePull {
  pullRequestId: number;
  title?: string;
  description?: string;
  status?: string;
  isDraft?: boolean;
  creationDate?: string;
  closedDate?: string;
  createdBy?: AzureUser | null;
  sourceRefName?: string;
  targetRefName?: string;
  lastMergeSourceCommit?: { commitId?: string } | null;
  forkSource?: { repository?: { name?: string } | null } | null;
  reviewers?: Array<{ vote?: number }> | null;
}

interface AzureCommit {
  commitId?: string;
  comment?: string;
  author?: { name?: string; email?: string; date?: string; imageUrl?: string } | null;
}

interface AzureStatus {
  state?: string;
  description?: string;
  context?: { name?: string; genre?: string } | null;
  targetUrl?: string;
}

interface AzureGraphUser {
  originId?: string;
  displayName?: string;
  principalName?: string;
  _links?: { avatar?: { href?: string } } | null;
}

function azureMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { message?: string };
    return parsed.message ?? null;
  } catch {
    return null;
  }
}

function trimRef(ref: string | undefined): string {
  return (ref ?? '').replace(/^refs\/heads\//, '');
}

export function azureForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider {
  const hostname = remote.host.split(':')[0];
  const rootBase =
    hostname === 'dev.azure.com'
      ? `https://dev.azure.com/${remote.owner}`
      : `https://${remote.host}`;
  const repoPath = `${rootBase}/${remote.project ?? ''}/_apis/git/repositories/${remote.repo}`;

  const requestJson = createForgeJsonRequest(http, 'azure', 'Azure DevOps', azureMessage);
  const request = (method: 'GET' | 'POST', path: string, payload?: unknown): Promise<unknown> =>
    requestJson(path, method, payload);

  const mapPull = (pull: AzurePull): PullRequestInfo => ({
    number: pull.pullRequestId,
    title: pull.title ?? `#${pull.pullRequestId}`,
    author: pull.createdBy?.displayName ?? pull.createdBy?.uniqueName ?? 'unknown',
    authorAvatarUrl: pull.createdBy?.imageUrl ?? null,
    sourceBranch: trimRef(pull.sourceRefName),
    targetBranch: trimRef(pull.targetRefName),
    url: `${remote.webUrl}/pullrequest/${pull.pullRequestId}`,
    state:
      pull.status === 'completed'
        ? 'merged'
        : pull.status === 'active'
          ? 'open'
          : 'closed',
    isDraft: pull.isDraft === true,
    isFromFork: Boolean(pull.forkSource?.repository),
    headSha: pull.lastMergeSourceCommit?.commitId ?? '',
    createdAt: toUnix(pull.creationDate),
    updatedAt: toUnix(pull.closedDate ?? pull.creationDate),
  });

  const mapCommit = (entry: AzureCommit): PullRequestCommit => ({
    sha: entry.commitId ?? '',
    message: (entry.comment ?? '').split('\n')[0],
    author: entry.author?.name ?? 'unknown',
    authorAvatarUrl: entry.author?.imageUrl ?? null,
    authoredAt: toUnix(entry.author?.date),
  });

  const mapStatusState = (state: string | undefined): PullRequestCheckState => {
    switch (state) {
      case 'succeeded':
      case 'notApplicable':
        return 'passing';
      case 'failed':
      case 'error':
        return 'failing';
      default:
        return 'pending';
    }
  };

  const mapReviewState = (pull: AzurePull): PullRequestReviewState => {
    const votes = (pull.reviewers ?? []).map((reviewer) => reviewer.vote ?? 0);
    if (votes.length === 0) return 'none';
    if (votes.some((vote) => vote <= -10)) return 'changes_requested';
    if (votes.every((vote) => vote >= 5)) return 'approved';
    return 'pending';
  };

  return {
    kind: 'azure',
    label: 'Azure DevOps',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      const data = (await request(
        'GET',
        `${repoPath}/pullrequests?searchCriteria.status=active&api-version=7.0`,
      )) as { value?: AzurePull[] };
      if (!Array.isArray(data.value)) {
        throw new ForgeError('Azure DevOps returned an unexpected response', 'azure');
      }
      return data.value.map(mapPull);
    },
    async getPullRequest(number: number): Promise<PullRequestDetail> {
      const data = (await request(
        'GET',
        `${repoPath}/pullrequests/${number}?api-version=7.0`,
      )) as AzurePull;
      return {
        pullRequest: mapPull(data),
        body: data.description ?? '',
        reviewState: mapReviewState(data),
      };
    },
    async listPullRequestCommits(number: number): Promise<PullRequestCommit[]> {
      const data = (await request(
        'GET',
        `${repoPath}/pullrequests/${number}/commits?api-version=7.0`,
      )) as { value?: AzureCommit[] };
      if (!Array.isArray(data.value)) {
        throw new ForgeError('Azure DevOps returned an unexpected response', 'azure');
      }
      return data.value.map(mapCommit);
    },
    async listPullRequestChecks(number: number): Promise<PullRequestChecks | null> {
      try {
        const data = (await request(
          'GET',
          `${repoPath}/pullrequests/${number}/statuses?api-version=7.1-preview.1`,
        )) as { value?: AzureStatus[] };
        const entries: PullRequestCheckEntry[] = (data.value ?? []).map((status) => ({
          name: status.context?.name ?? status.context?.genre ?? status.description ?? 'status',
          state: mapStatusState(status.state),
          url: status.targetUrl ?? null,
        }));
        if (entries.length === 0) return null;
        return { status: overallCheckStatus(entries), entries };
      } catch {
        return null;
      }
    },
    supportsIssues: false,
    async listOpenIssues(): Promise<never> {
      return unsupportedIssues('azure', 'Azure DevOps');
    },
    async getIssue(): Promise<never> {
      return unsupportedIssues('azure', 'Azure DevOps');
    },
    async defaultBranch(): Promise<string> {
      const data = (await request('GET', `${repoPath}?api-version=7.0`)) as {
        defaultBranch?: string;
      };
      return trimRef(data.defaultBranch) || 'main';
    },
    async authorAvatar({ sha }): Promise<string | null> {
      try {
        const data = (await request(
          'GET',
          `${repoPath}/commits/${sha}?api-version=7.0`,
        )) as AzureCommit;
        return data.author?.imageUrl ?? null;
      } catch {
        return null;
      }
    },
    async currentUser(): Promise<null> {
      return null;
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const data = (await request(
        'GET',
        `${rootBase}/_apis/graph/users?api-version=7.1-preview.1`,
      )) as { value?: AzureGraphUser[] };
      if (!Array.isArray(data.value)) return [];
      return data.value
        .filter((user) => user.principalName)
        .map((user) => ({
          id: user.originId ?? (user.principalName as string),
          username: user.principalName as string,
          name: user.displayName ?? (user.principalName as string),
          avatarUrl: user._links?.avatar?.href ?? null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const reviewers = (input.reviewerIds ?? []).map((id) => ({ id }));
      const data = (await request('POST', `${repoPath}/pullrequests?api-version=7.0`, {
        sourceRefName: `refs/heads/${input.sourceBranch}`,
        targetRefName: `refs/heads/${input.targetBranch}`,
        title: input.title,
        description: input.body,
        isDraft: input.draft,
        ...(reviewers.length ? { reviewers } : {}),
      })) as AzurePull;
      return mapPull(data);
    },
    async pullRequestDiff(): Promise<PullRequestDiff> {
      throw new ForgeError('Agent reviews are not available for Azure DevOps yet', 'azure');
    },
    async submitReview(): Promise<SubmitReviewResult> {
      throw new ForgeError('Agent reviews are not available for Azure DevOps yet', 'azure');
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('azure', pr);
    },
  };
}
