import type { PullRequestInfo } from './types';

export function stripRemoteBranchPrefix(branchRef: string, remoteName?: string | null): string {
  const trimmed = branchRef.trim();
  if (!trimmed) return trimmed;
  if (remoteName) {
    const prefix = `${remoteName}/`;
    if (trimmed.startsWith(prefix)) return trimmed.slice(prefix.length);
  }
  const slash = trimmed.indexOf('/');
  if (slash === -1) return trimmed;
  return trimmed.slice(slash + 1);
}

export function pullRequestForBranchRef(
  prs: PullRequestInfo[],
  branchRef: string,
  remoteName?: string | null,
): PullRequestInfo | undefined {
  const trimmed = branchRef.trim();
  if (!trimmed || prs.length === 0) return undefined;
  const stripped = stripRemoteBranchPrefix(trimmed, remoteName);
  const candidates = new Set<string>([trimmed, stripped]);
  if (remoteName) candidates.add(`${remoteName}/${stripped}`);
  const matches = prs.filter((pr) => {
    const source = pr.sourceBranch.trim();
    if (!source) return false;
    return (
      candidates.has(source) ||
      candidates.has(stripRemoteBranchPrefix(source, remoteName)) ||
      (remoteName !== null && remoteName !== undefined && candidates.has(`${remoteName}/${source}`))
    );
  });
  if (matches.length === 0) return undefined;
  if (matches.length === 1) return matches[0];
  return matches.slice().sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

export function pullRequestIndexByBranch(
  prs: PullRequestInfo[],
  branchRefs: string[],
  remoteName?: string | null,
): Map<string, PullRequestInfo> {
  const map = new Map<string, PullRequestInfo>();
  for (const ref of branchRefs) {
    const pr = pullRequestForBranchRef(prs, ref, remoteName);
    if (pr) map.set(ref, pr);
  }
  return map;
}