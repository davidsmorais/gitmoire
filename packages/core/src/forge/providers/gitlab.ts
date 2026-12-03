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

interface GitlabMergeRequest {
  iid: number;
  title?: string;
  web_url?: string;
  state?: string;
  draft?: boolean;
  work_in_progress?: boolean;
  sha?: string;
  created_at?: string;
  updated_at?: string;
  description?: string | null;
  blocking_discussions_resolved?: boolean;
  author?: { username?: string; avatar_url?: string } | null;
  source_branch?: string;
  target_branch?: string;
  source_project_id?: number;
  target_project_id?: number;
}

interface GitlabIssue {
  iid: number;
  title?: string;
  web_url?: string;
  state?: string;
  description?: string | null;
  user_notes_count?: number;
  created_at?: string;
  updated_at?: string;
  author?: { username?: string; avatar_url?: string } | null;
  assignees?: Array<{ username?: string }> | null;
  assignee?: { username?: string } | null;
  labels?: string[];
}

interface GitlabCommit {
  id?: string;
  title?: string;
  message?: string;
  author_name?: string;
  authored_date?: string;
}

interface GitlabChange {
  old_path?: string;
  new_path?: string;
  new_file?: boolean;
  deleted_file?: boolean;
  renamed_file?: boolean;
  diff?: string;
}

interface GitlabChanges {
  sha?: string;
  diff_refs?: { base_sha?: string; start_sha?: string; head_sha?: string };
  changes?: GitlabChange[];
}

interface GitlabPipeline {
  id?: number;
  status?: string;
  ref?: string;
  web_url?: string;
}

function gitlabMessage(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { message?: string | string[]; error?: string };
    if (Array.isArray(parsed.message)) return parsed.message.join('; ');
    return parsed.message ?? parsed.error ?? null;
  } catch {
    return null;
  }
}

const workingBaseByHost = new Map<string, number>();

export function gitlabForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider {
  const projectId = encodeURIComponent(`${remote.owner}/${remote.repo}`);
  const bases = [`${remote.scheme}://${remote.host}/api/v4`];
  if (remote.scheme === 'https' && remote.host.split(':')[0] !== 'gitlab.com') {
    bases.push(`http://${remote.host}/api/v4`);
  }
  const baseIndex = () => Math.min(workingBaseByHost.get(remote.host) ?? 0, bases.length - 1);

  const requestJson = createForgeJsonRequest(http, 'gitlab', 'GitLab', gitlabMessage);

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

  const mapMergeRequest = (mr: GitlabMergeRequest): PullRequestInfo => ({
    number: mr.iid,
    title: mr.title ?? `!${mr.iid}`,
    author: mr.author?.username ?? 'unknown',
    authorAvatarUrl: mr.author?.avatar_url ?? null,
    sourceBranch: mr.source_branch ?? '',
    targetBranch: mr.target_branch ?? '',
    url: mr.web_url ?? remote.webUrl,
    state: mr.state === 'merged' ? 'merged' : mr.state === 'closed' ? 'closed' : 'open',
    isDraft: mr.draft === true || mr.work_in_progress === true,
    isFromFork:
      mr.source_project_id !== undefined &&
      mr.target_project_id !== undefined &&
      mr.source_project_id !== mr.target_project_id,
    headSha: mr.sha ?? '',
    createdAt: toUnix(mr.created_at),
    updatedAt: toUnix(mr.updated_at),
  });

  const mapIssue = (issue: GitlabIssue): IssueInfo => ({
    number: issue.iid,
    title: issue.title ?? `#${issue.iid}`,
    author: issue.author?.username ?? 'unknown',
    authorAvatarUrl: issue.author?.avatar_url ?? null,
    url: issue.web_url ?? remote.webUrl,
    state: issue.state === 'closed' ? 'closed' : 'open',
    labels: issue.labels ?? [],
    assignees: [...(issue.assignees ?? []), ...(issue.assignee ? [issue.assignee] : [])]
      .map((user) => user.username ?? '')
      .filter(Boolean)
      .filter((login, index, all) => all.indexOf(login) === index),
    commentCount: issue.user_notes_count ?? 0,
    createdAt: toUnix(issue.created_at),
    updatedAt: toUnix(issue.updated_at),
  });

  const mapCommit = (entry: GitlabCommit): PullRequestCommit => ({
    sha: entry.id ?? '',
    message: entry.title ?? (entry.message ?? '').split('\n')[0],
    author: entry.author_name ?? 'unknown',
    authorAvatarUrl: null,
    authoredAt: toUnix(entry.authored_date),
  });

  const mapPipelineState = (status: string | undefined): PullRequestCheckState => {
    switch (status) {
      case 'success':
        return 'passing';
      case 'failed':
      case 'canceled':
        return 'failing';
      default:
        return 'pending';
    }
  };

  const mapReviewState = (mr: GitlabMergeRequest): PullRequestReviewState =>
    mr.blocking_discussions_resolved === false ? 'changes_requested' : 'none';

  return {
    kind: 'gitlab',
    label: 'GitLab',
    async listOpenPullRequests(): Promise<PullRequestInfo[]> {
      const data = (await request(
        'GET',
        `/projects/${projectId}/merge_requests?state=opened&order_by=updated_at&sort=desc&per_page=50`,
      )) as GitlabMergeRequest[];
      if (!Array.isArray(data)) throw new ForgeError('GitLab returned an unexpected response', 'gitlab');
      return data.map(mapMergeRequest);
    },
    async getPullRequest(number: number): Promise<PullRequestDetail> {
      const data = (await request(
        'GET',
        `/projects/${projectId}/merge_requests/${number}`,
      )) as GitlabMergeRequest;
      return {
        pullRequest: mapMergeRequest(data),
        body: data.description ?? '',
        reviewState: mapReviewState(data),
      };
    },
    async listPullRequestCommits(number: number): Promise<PullRequestCommit[]> {
      const data = (await request(
        'GET',
        `/projects/${projectId}/merge_requests/${number}/commits?per_page=100`,
      )) as GitlabCommit[];
      if (!Array.isArray(data)) throw new ForgeError('GitLab returned an unexpected response', 'gitlab');
      return data.map(mapCommit);
    },
    async pullRequestDiff(number: number): Promise<PullRequestDiff> {
      const data = (await request(
        'GET',
        `/projects/${projectId}/merge_requests/${number}/changes`,
      )) as GitlabChanges;
      const refs = {
        baseSha: data.diff_refs?.base_sha ?? '',
        startSha: data.diff_refs?.start_sha ?? '',
        headSha: data.diff_refs?.head_sha ?? data.sha ?? '',
      };
      const changes = Array.isArray(data.changes) ? data.changes : [];
      return {
        headSha: refs.headSha,
        diffRefs: refs,
        files: changes
          .filter((change) => change.new_path || change.old_path)
          .map((change) =>
            makeReviewFile({
              path: change.new_path ?? change.old_path ?? '',
              oldPath: change.old_path ?? null,
              patch: change.diff ?? '',
              binary: !change.diff,
            }),
          ),
      };
    },
    async submitReview(input: SubmitReviewInput): Promise<SubmitReviewResult> {
      const refs = input.diffRefs;
      if (!refs?.baseSha || !refs.startSha || !refs.headSha) {
        throw new ForgeError('GitLab needs diff refs before posting a review', 'gitlab');
      }
      if (!input.body.trim() && input.comments.length === 0) {
        throw new ForgeError('Nothing to post: add a summary or at least one finding', 'gitlab');
      }
      const createDraft = (payload: Record<string, unknown>): Promise<unknown> =>
        request('POST', `/projects/${projectId}/merge_requests/${input.number}/draft_notes`, payload);
      const errors: string[] = [];
      let summary = false;
      if (input.body.trim()) {
        await createDraft({ body: input.body });
        summary = true;
      }
      let inline = 0;
      for (const comment of input.comments) {
        try {
          await createDraft({
            body: comment.body,
            position: {
              base_sha: refs.baseSha,
              start_sha: refs.startSha,
              head_sha: refs.headSha,
              position_type: 'text',
              old_path: comment.oldPath ?? comment.path,
              new_path: comment.path,
              ...(comment.side === 'old'
                ? { old_line: comment.endLine }
                : { new_line: comment.endLine }),
            },
          });
          inline += 1;
        } catch (error) {
          errors.push((error as { message?: string }).message ?? String(error));
        }
      }
      if (summary || inline > 0) {
        await request(
          'POST',
          `/projects/${projectId}/merge_requests/${input.number}/draft_notes/bulk_publish`,
        );
      }
      return {
        url: `${remote.webUrl}/-/merge_requests/${input.number}`,
        inline,
        summary,
        failed: errors.length,
        errors,
      };
    },
    async listPullRequestChecks(number: number): Promise<PullRequestChecks | null> {
      try {
        const data = (await request(
          'GET',
          `/projects/${projectId}/merge_requests/${number}/pipelines`,
        )) as GitlabPipeline[];
        if (!Array.isArray(data)) return null;
        const entries: PullRequestCheckEntry[] = data.map((pipeline) => ({
          name: `Pipeline #${pipeline.id ?? '?'}`,
          state: mapPipelineState(pipeline.status),
          url: pipeline.web_url ?? null,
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
        `/projects/${projectId}/issues?state=opened&order_by=updated_at&sort=desc&per_page=50`,
      )) as GitlabIssue[];
      if (!Array.isArray(data)) throw new ForgeError('GitLab returned an unexpected response', 'gitlab');
      return data.map(mapIssue);
    },
    async getIssue(number: number): Promise<IssueDetail> {
      const data = (await request('GET', `/projects/${projectId}/issues/${number}`)) as GitlabIssue;
      return { issue: mapIssue(data), body: data.description ?? '' };
    },
    async authorAvatar({ email }): Promise<string | null> {
      const data = (await request('GET', `/avatar?email=${encodeURIComponent(email)}&size=64`)) as {
        avatar_url?: string | null;
      };
      return data.avatar_url ?? null;
    },
    async currentUser(): Promise<ForgeUser | null> {
      try {
        const data = (await request('GET', '/user')) as {
          id?: number;
          username?: string;
          name?: string;
          avatar_url?: string | null;
        };
        if (!data.username) return null;
        return {
          id: String(data.id ?? data.username),
          username: data.username,
          name: data.name ?? data.username,
          avatarUrl: data.avatar_url ?? null,
        };
      } catch {
        return null;
      }
    },
    async defaultBranch(): Promise<string> {
      const data = (await request('GET', `/projects/${projectId}`)) as { default_branch?: string };
      return data.default_branch ?? 'main';
    },
    async listReviewerCandidates(): Promise<ForgeUser[]> {
      const data = (await request(
        'GET',
        `/projects/${projectId}/members/all?per_page=100`,
      )) as Array<{ id?: number; username?: string; name?: string; avatar_url?: string; state?: string }>;
      if (!Array.isArray(data)) return [];
      return data
        .filter((user) => user.id !== undefined && user.username && user.state !== 'blocked')
        .map((user) => ({
          id: String(user.id),
          username: user.username as string,
          name: user.name ?? (user.username as string),
          avatarUrl: user.avatar_url ?? null,
        }));
    },
    async createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo> {
      const title = input.draft && !/^draft:/i.test(input.title) ? `Draft: ${input.title}` : input.title;
      const reviewerIds = (input.reviewerIds ?? [])
        .map((id) => Number(id))
        .filter((id) => Number.isFinite(id));
      const data = (await request('POST', `/projects/${projectId}/merge_requests`, {
        title,
        description: input.body,
        source_branch: input.sourceBranch,
        target_branch: input.targetBranch,
        ...(reviewerIds.length ? { reviewer_ids: reviewerIds } : {}),
      })) as GitlabMergeRequest;
      return mapMergeRequest(data);
    },
    checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null {
      return pullRequestCheckoutSpec('gitlab', pr);
    },
  };
}
