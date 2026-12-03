export type PullRequestState = 'open' | 'closed' | 'merged';

export interface PullRequestInfo {
  number: number;
  title: string;
  author: string;
  authorAvatarUrl: string | null;
  sourceBranch: string;
  targetBranch: string;
  url: string;
  state: PullRequestState;
  isDraft: boolean;
  isFromFork: boolean;
  headSha: string;
  createdAt: number;
  updatedAt: number;
}

export interface PullRequestCommit {
  sha: string;
  message: string;
  author: string;
  authorAvatarUrl: string | null;
  authoredAt: number;
}

export type PullRequestCheckState = 'passing' | 'failing' | 'pending';

export interface PullRequestCheckEntry {
  name: string;
  state: PullRequestCheckState;
  url: string | null;
}

export interface PullRequestChecks {
  status: PullRequestCheckState;
  entries: PullRequestCheckEntry[];
}

export type PullRequestReviewState = 'approved' | 'changes_requested' | 'pending' | 'none';

export interface PullRequestDetail {
  pullRequest: PullRequestInfo;
  body: string;
  reviewState: PullRequestReviewState;
}

export type IssueState = 'open' | 'closed';

export interface IssueInfo {
  number: number;
  title: string;
  author: string;
  authorAvatarUrl: string | null;
  url: string;
  state: IssueState;
  labels: string[];
  assignees: string[];
  commentCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface IssueDetail {
  issue: IssueInfo;
  body: string;
}

export interface PullRequestDiffFile {
  path: string;
  oldPath: string | null;
  patch: string;
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface PullRequestDiff {
  headSha: string;
  files: PullRequestDiffFile[];
  diffRefs?: {
    baseSha: string;
    startSha: string;
    headSha: string;
  };
  truncatedFiles?: number;
}

export interface ReviewInlineComment {
  path: string;
  oldPath?: string | null;
  startLine: number | null;
  endLine: number;
  side: 'old' | 'new';
  body: string;
}

export interface SubmitReviewInput {
  number: number;
  body: string;
  comments: ReviewInlineComment[];
  headSha?: string | null;
  diffRefs?: PullRequestDiff['diffRefs'];
}

export interface SubmitReviewResult {
  url: string | null;
  inline: number;
  summary: boolean;
  failed: number;
  errors: string[];
}

export interface ForgeUser {
  id: string;
  username: string;
  name: string;
  avatarUrl: string | null;
}

export interface CreatePullRequestInput {
  title: string;
  body: string;
  sourceBranch: string;
  targetBranch: string;
  draft: boolean;
  reviewerIds?: string[];
}

export interface PullRequestCheckoutSpec {
  sourceRef: string;
  localBranch: string;
  track: boolean;
}

export class ForgeError extends Error {
  constructor(
    message: string,
    public readonly forge: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ForgeError';
  }
}
