import type { HttpClient } from '../ai/types';
import type { ForgeRemote } from './remote';
import type {
  CreatePullRequestInput,
  ForgeUser,
  IssueDetail,
  IssueInfo,
  PullRequestChecks,
  PullRequestCheckoutSpec,
  PullRequestCommit,
  PullRequestDetail,
  PullRequestDiff,
  PullRequestInfo,
  SubmitReviewInput,
  SubmitReviewResult,
} from './types';
import { githubForgeProvider } from './providers/github';
import { gitlabForgeProvider } from './providers/gitlab';
import { bitbucketForgeProvider } from './providers/bitbucket';
import { bitbucketServerForgeProvider } from './providers/bitbucketServer';
import { azureForgeProvider } from './providers/azure';
import { giteaForgeProvider } from './providers/gitea';

export interface ForgeProvider {
  readonly kind: ForgeRemote['kind'];
  readonly label: string;
  listOpenPullRequests(): Promise<PullRequestInfo[]>;
  getPullRequest(number: number): Promise<PullRequestDetail>;
  listPullRequestCommits(number: number): Promise<PullRequestCommit[]>;
  listPullRequestChecks(number: number): Promise<PullRequestChecks | null>;
  pullRequestDiff(number: number): Promise<PullRequestDiff>;
  submitReview(input: SubmitReviewInput): Promise<SubmitReviewResult>;
  /** False when the adapter has no issue tracker integration (Bitbucket Server, Azure DevOps). */
  readonly supportsIssues: boolean;
  listOpenIssues(): Promise<IssueInfo[]>;
  getIssue(number: number): Promise<IssueDetail>;
  defaultBranch(): Promise<string>;
  listReviewerCandidates(): Promise<ForgeUser[]>;
  createPullRequest(input: CreatePullRequestInput): Promise<PullRequestInfo>;
  checkoutSpec(pr: PullRequestInfo): PullRequestCheckoutSpec | null;
  authorAvatar(input: { email: string; sha: string }): Promise<string | null>;
  currentUser(): Promise<ForgeUser | null>;
}

export function createForgeProvider(remote: ForgeRemote, http: HttpClient): ForgeProvider | null {
  switch (remote.kind) {
    case 'github':
      return githubForgeProvider(remote, http);
    case 'gitlab':
      return gitlabForgeProvider(remote, http);
    case 'bitbucket':
      return bitbucketForgeProvider(remote, http);
    case 'bitbucket-server':
      return bitbucketServerForgeProvider(remote, http);
    case 'azure':
      return azureForgeProvider(remote, http);
    case 'gitea':
      return giteaForgeProvider(remote, http);
  }
}
