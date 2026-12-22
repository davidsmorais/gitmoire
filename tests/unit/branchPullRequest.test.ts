import { describe, expect, it } from 'vitest';
import {
  pullRequestForBranchRef,
  pullRequestIndexByBranch,
  stripRemoteBranchPrefix,
  type PullRequestInfo,
} from '@darkmagicstudios/core';

const pr = (number: number, sourceBranch: string, updatedAt: number): PullRequestInfo => ({
  number,
  title: `PR ${number}`,
  author: 'dev',
  authorAvatarUrl: null,
  sourceBranch,
  targetBranch: 'main',
  url: `https://example.com/pr/${number}`,
  state: 'open',
  isDraft: false,
  isFromFork: false,
  headSha: 'abc',
  createdAt: updatedAt - 1000,
  updatedAt,
});

describe('pullRequestForBranchRef', () => {
  it('matches a local branch to an open pull request head', () => {
    const prs = [pr(12, 'feat/ui', 100)];
    expect(pullRequestForBranchRef(prs, 'feat/ui', 'origin')?.number).toBe(12);
  });

  it('strips remote prefixes before matching', () => {
    const prs = [pr(7, 'feat/ui', 100)];
    expect(pullRequestForBranchRef(prs, 'origin/feat/ui', 'origin')?.number).toBe(7);
    expect(stripRemoteBranchPrefix('origin/feat/ui', 'origin')).toBe('feat/ui');
  });

  it('does not strip slash segments from local branch names', () => {
    const prs = [pr(9, 'feat/login', 100)];
    expect(pullRequestForBranchRef(prs, 'feat/login', 'origin')?.number).toBe(9);
    expect(pullRequestForBranchRef(prs, 'fix/login', 'origin')).toBeUndefined();
    expect(pullRequestForBranchRef(prs, 'origin/feat/login', 'origin')?.number).toBe(9);
    expect(stripRemoteBranchPrefix('feat/login', 'origin')).toBe('feat/login');
  });

  it('picks the newest pull request when several share a branch name', () => {
    const prs = [pr(1, 'feat/x', 10), pr(2, 'feat/x', 50)];
    expect(pullRequestForBranchRef(prs, 'feat/x', 'origin')?.number).toBe(2);
  });

  it('builds a branch ref index for sidebar and graph chips', () => {
    const prs = [pr(4, 'hotfix', 20)];
    const map = pullRequestIndexByBranch(prs, ['hotfix', 'origin/other'], 'origin');
    expect(map.get('hotfix')?.number).toBe(4);
    expect(map.has('origin/other')).toBe(false);
  });
});
