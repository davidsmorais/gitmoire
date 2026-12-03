import type { HttpClient } from '../../ai/types';
import { reviewDiffFilesFromUnifiedPatch } from '../../ai/review';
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

interface BitbucketEndpoint {
  branch?: { name?: string };
  commit?: { hash?: string };
  repository?: { full_name?: string } | null;
}

interface BitbucketParticipant {
  role?: string;
  approved?: boolean;
  state?: string | null;
}

interface BitbucketPull {
  id: number;
  title?: string;
  state?: string;
  draft?: boolean;
  description?: string | null;
  created_on?: string;
  updated_on?: string;
  author?: { display_name?: string; nickname?: string; links?: { avatar?: { href?: string } } } | null;
  source?: BitbucketEndpoint;
  destination?: BitbucketEndpoint;
  participants?: BitbucketParticipant[];
  links?: { html?: { href?: string } };
}

interface BitbucketIssue {
  id: number;
  title?: string;
  state?: string;
  content?: { raw?: string } | null;
  created_on?: string;
  updated_on?: string;
  reporter?: { display_name?: string; nickname?: string; links?: { avatar?: { href?: string } } } | null;
  links?: { html?: { href?: string } };
}

interface BitbucketCommit {
  hash?: string;
  message?: string;
  date?: string;
  author?: {
    raw?: string;
    user?: { display_name?: string; links?: { avatar?: { href?: string } } } | null;
  } | null;
}

interface BitbucketStatus {
  key?: string;
  name?: string;
  state?: string;
  url?: string;
}

function bitbucketMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string; detail?: string } };
    const message = parsed.error?.message ?? null;
    const detail = parsed.error?.detail;
    return message && detail ? `${message} (${detail})` : message;
  } catch {
    return null;
  }
}

export function bitbucketForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider {
  const apiBase = 'https://api.bitbucket.org/2.0';
  const repoPath = `${remote.owner}/${remote.repo}`;

  const requestJson = createForgeJsonRequest(http, 'bitbucket', 'Bitbucket', bitbucketMessage);
  const request = (method: 'GET' | 'POST', path: string, payload?: unknown): Promise<unknown> =>
    requestJson(`${apiBase}${path}`, method, payload);
  const requestRaw = async (path: string): Promise<string> => {
    const res = await http({
      url: `${apiBase}${path}`,
      method: 'GET',
      headers: { accept: 'text/plain' },
    });
    if (res.status < 200 || res.status >= 300) {
      const detail = bitbucketMessage(res.body);
      throw new ForgeError(
        `Bitbucket request failed (${res.status})${detail ? `: ${detail}` : ''}`,
        'bitbucket',
        res.status,
      );
    }
    return res.body;
  };

  const mapPull = (pull: BitbucketPull): PullRequestInfo => {
    const sourceRepo = pull.source?.repository?.full_name ?? null;
    return {
      number: pull.id,
      title: pull.title ?? `#${pull.id}`,
      author: pull.author?.nickname ?? pull.author?.display_name ?? 'unknown',
      authorAvatarUrl: pull.author?.links?.avatar?.href ?? null,
      sourceBranch: pull.source?.branch?.name ?? '',
      targetBranch: pull.destination?.branch?.name ?? '',
      url: pull.links?.html?.href ?? remote.webUrl,
      state: pull.state === 'MERGED' ? 'merged' : pull.state === 'OPEN' ? 'open' : 'closed',
      isDraft: pull.draft === true,
      isFromFork: sourceRepo === null || sourceRepo.toLowerCase() !== repoPath.toLowerCase(),
      headSha: pull.source?.commit?.hash ?? '',
      createdAt: toUnix(pull.created_on),
      updatedAt: toUnix(pull.updated_on),
    };
  };

  const mapIssue = (issue: BitbucketIssue): IssueInfo => ({
    number: issue.id,
    title: issue.title ?? `#${issue.id}`,
    author: issue.reporter?.nickname ?? issue.reporter?.display_name ?? 'unknown',
    authorAvatarUrl: issue.reporter?.links?.avatar?.href ?? null,
    url: issue.links?.html?.href ?? `${remote.webUrl}/issues/${issue.id}`,
    state: issue.state === 'new' || issue.state === 'open' ? 'open' : 'closed',
    labels: [],
    assignees: [],
    commentCount: 0,
    createdAt: toUnix(issue.created_on),
    updatedAt: toUnix(issue.updated_on),
  });

  const mapCommit = (entry: BitbucketCommit): PullRequestCommit => ({
    sha: entry.hash ?? '',
    message: (entry.message ?? '').split('\n')[0],
    author: entry.author?.user?.display_name ?? entry.author?.raw ?? 'unknown',
    authorAvatarUrl: entry.author?.user?.links?.avatar?.href ?? null,
    authoredAt: toUnix(entry.date),
  });

  const mapStatusState = (state: string | undefined): PullRequestCheckState => {
    switch (state) {
      case 'SUCCESSFUL':
        return 'passing';
      case 'FAILED':
      case 'STOPPED':
        return 'failing';
      default:
        return 'pending';
    }
  };

  const mapReviewState = (pull: BitbucketPull): PullRequestReviewState => {
    const reviewers = (pull.participants ?? []).filter((entry) => entry.role === 'REVIEWER');
    if (reviewers.some((entry) => entry.state === 'changes_requested')) return 'changes_requested';
    if (reviewers.some((entry) => entry.approved === true)) return 'approved';
    return reviewers.length > 0 ? 'pending' : 'none';
  };

  return {
    kind: 'bitbucket',
    label: 'Bitbucket',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      const data = (await request(
        'GET',
        `/repositories/${repoPath}/pullrequests?state=OPEN&sort=-updated_on&pagelen=50`,
      )) as { values?: BitbucketPull[] };
      if (!Array.isArray(data.values)) {
        throw new ForgeError('Bitbucket returned an unexpected response', 'bitbucket');
      }
      return data.values.map(mapPull);
    },
    async getPullRequest(number: number): Promise<PullRequestDetail> {
      const data = (await request(
        'GET',
        `/repositories/${repoPath}/pullrequests/${number}`,
      )) as BitbucketPull;
      return {
        pullRequest: mapPull(data),
        body: data.description ?? '',
        reviewState: mapReviewState(data),
      };
    },
    async listPullRequestCommits(number: number): Promise<PullRequestCommit[]> {
      const data = (await request(
        'GET',
        `/repositories/${repoPath}/pullrequests/${number}/commits?pagelen=100`,
      )) as { values?: BitbucketCommit[] };
      if (!Array.isArray(data.values)) {
        throw new ForgeError('Bitbucket returned an unexpected response', 'bitbucket');
      }
      return data.values.map(mapCommit);
    },
    async pullRequestDiff(number: number): Promise<PullRequestDiff> {
      const [pull, raw] = await Promise.all([
        request('GET', `/repositories/${repoPath}/pullrequests/${number}`) as Promise<BitbucketPull>,
        requestRaw(`/repositories/${repoPath}/pullrequests/${number}/diff`),
      ]);
      const files = reviewDiffFilesFromUnifiedPatch(raw);
      return {
        headSha: pull.source?.commit?.hash ?? '',
        files,
      };
    },
    async submitReview(input: SubmitReviewInput): Promise<SubmitReviewResult> {
      if (!input.body.trim() && input.comments.length === 0) {
        throw new ForgeError('Nothing to post: add a summary or at least one finding', 'bitbucket');
      }
      const errors: string[] = [];
      let summary = false;
      if (input.body.trim()) {
        try {
          await request('POST', `/repositories/${repoPath}/pullrequests/${input.number}/comments`, {
            content: { raw: input.body },
          });
          summary = true;
        } catch (error) {
          errors.push((error as { message?: string }).message ?? String(error));
        }
      }
      let inline = 0;
      for (const comment of input.comments) {
        try {
          await request('POST', `/repositories/${repoPath}/pullrequests/${input.number}/comments`, {
            content: { raw: comment.body },
            inline: {
              path: comment.path,
              ...(comment.side === 'old'
                ? { from: comment.endLine }
                : { to: comment.endLine }),
            },
          });
          inline += 1;
        } catch (error) {
          errors.push((error as { message?: string }).message ?? String(error));
        }
      }
      return {
        url: `${remote.webUrl}/pull-requests/${input.number}`,
        inline,
        summary,
        failed: errors.length,
        errors,
      };
    },
    async listPullRequestChecks(number: number): Promise<PullRequestChecks | null> {
      try {
        const pull = (await request(
          'GET',
          `/repositories/${repoPath}/pullrequests/${number}`,
        )) as BitbucketPull;
        const sha = pull.source?.commit?.hash;
        if (!sha) return null;
        const data = (await request('GET', `/repositories/${repoPath}/commit/${sha}/statuses`)) as {
          values?: BitbucketStatus[];
        };
        const entries: PullRequestCheckEntry[] = (data.values ?? []).map((status) => ({
          name: status.name ?? status.key ?? 'status',
          state: mapStatusState(status.state),
          url: status.url ?? null,
        }));
        if (entries.length === 0) return null;
        return { status: overallCheckStatus(entries), entries };
      } catch {
        return null;
      }
    },
    supportsIssues: true,
    async listOpenIssues(): Promise<IssueInfo[]> {
      const query = encodeURIComponent('state="new" OR state="open"');
      const data = (await request(
        'GET',
        `/repositories/${repoPath}/issues?q=${query}&sort=-updated_on&pagelen=50`,
      )) as { values?: BitbucketIssue[] };
      if (!Array.isArray(data.values)) {
        throw new ForgeError('Bitbucket returned an unexpected response', 'bitbucket');
      }
      return data.values.map(mapIssue);
    },
    async getIssue(number: number): Promise<IssueDetail> {
      const data = (await request('GET', `/repositories/${repoPath}/issues/${number}`)) as BitbucketIssue;
      return { issue: mapIssue(data), body: data.content?.raw ?? '' };
    },
    async defaultBranch(): Promise<string> {
      const data = (await request('GET', `/repositories/${repoPath}`)) as {
        mainbranch?: { name?: string };
      };
      return data.mainbranch?.name ?? 'main';
    },
    async authorAvatar({ sha }): Promise<string | null> {
      const data = (await request('GET', `/repositories/${repoPath}/commit/${sha}`)) as {
        author?: { user?: { links?: { avatar?: { href?: string | null } } } | null } | null;
      };
      return data.author?.user?.links?.avatar?.href ?? null;
    },
    async currentUser(): Promise<ForgeUser | null> {
      try {
        const data = (await request('GET', '/user')) as {
          uuid?: string;
          nickname?: string;
          display_name?: string;
          links?: { avatar?: { href?: string } };
        };
        const username = data.nickname ?? data.display_name;
        if (!username) return null;
        return {
          id: data.uuid ?? username,
          username,
          name: data.display_name ?? username,
          avatarUrl: data.links?.avatar?.href ?? null,
        };
      } catch {
        return null;
      }
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const workspace = remote.owner;
      const data = (await request(
        'GET',
        `/workspaces/${workspace}/members?pagelen=100`,
      )) as {
        values?: Array<{
          user?: { uuid?: string; nickname?: string; display_name?: string; links?: { avatar?: { href?: string } } };
        }>;
      };
      if (!Array.isArray(data.values)) return [];
      return data.values
        .filter((member) => member.user?.uuid)
        .map((member) => ({
          id: member.user?.uuid as string,
          username: member.user?.nickname ?? member.user?.display_name ?? '',
          name: member.user?.display_name ?? member.user?.nickname ?? '',
          avatarUrl: member.user?.links?.avatar?.href ?? null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const data = (await request('POST', `/repositories/${repoPath}/pullrequests`, {
        title: input.title,
        description: input.body,
        source: { branch: { name: input.sourceBranch } },
        destination: { branch: { name: input.targetBranch } },
        ...(input.draft ? { draft: true } : {}),
        ...(input.reviewerIds?.length
          ? { reviewers: input.reviewerIds.map((uuid) => ({ uuid })) }
          : {}),
      })) as BitbucketPull;
      return mapPull(data);
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('bitbucket', pr);
    },
  };
}
