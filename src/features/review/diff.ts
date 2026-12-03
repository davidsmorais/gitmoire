import type { ForgeProvider, ForgeRemote, ReviewDiff, ReviewDiffFile, ReviewTarget } from '@darkmagicstudios/core';
import { fileDiffToPatch } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { forgeProviderFor } from '@/features/forge/store';

const MAX_FILES = 200;

interface PendingFile {
  path: string;
  oldPath: string | null;
  patches: string[];
  additions: number;
  deletions: number;
  binary: boolean;
}

function collect(files: Map<string, PendingFile>, patch: string, source: {
  path: string;
  oldPath: string | null;
  additions: number;
  deletions: number;
  binary: boolean;
}): void {
  const existing = files.get(source.path);
  if (!existing) {
    files.set(source.path, {
      path: source.path,
      oldPath: source.oldPath,
      patches: patch ? [patch] : [],
      additions: source.additions,
      deletions: source.deletions,
      binary: source.binary,
    });
    return;
  }
  if (patch) existing.patches.push(patch);
  existing.additions += source.additions;
  existing.deletions += source.deletions;
  existing.binary = existing.binary && source.binary;
}

function flush(files: Map<string, PendingFile>): ReviewDiffFile[] {
  return [...files.values()].map((file) => ({
    path: file.path,
    oldPath: file.oldPath,
    patch: file.patches.join('\n'),
    additions: file.additions,
    deletions: file.deletions,
    binary: file.binary || file.patches.length === 0,
  }));
}

export async function loadWorkingReviewDiff(
  repoPath: string,
  headSha: string,
  label = 'Working changes',
): Promise<ReviewDiff> {
  const status = await ipc.status(repoPath);
  const files = new Map<string, PendingFile>();
  let truncatedFiles = 0;
  const paths = [...new Set(status.files.map((file) => file.path))].slice(0, MAX_FILES);
  if (status.files.length > paths.length) truncatedFiles = status.files.length - paths.length;

  for (const path of paths) {
    const entry = status.files.find((file) => file.path === path);
    if (!entry || entry.unstaged === 'conflicted') continue;
    const sides = [
      entry.staged ? true : null,
      entry.unstaged ? false : null,
    ].filter((side): side is boolean => side !== null);
    if (sides.length === 0) continue;
    for (const staged of sides) {
      const diff = await ipc.diffFile(repoPath, path, staged, 3);
      if (diff.truncated) truncatedFiles += 1;
      collect(files, fileDiffToPatch(diff), {
        path: diff.path,
        oldPath: diff.oldPath,
        additions: diff.additions,
        deletions: diff.deletions,
        binary: diff.isBinary || diff.isImage,
      });
    }
  }

  return {
    label,
    headSha,
    files: flush(files),
    ...(truncatedFiles > 0 ? { truncatedFiles } : {}),
  };
}

export async function loadBranchReviewDiff(
  repoPath: string,
  base: string,
  head: string | null,
  headLabel: string,
): Promise<ReviewDiff> {
  const compare = await ipc.compareRefs(repoPath, base, head || 'HEAD');
  const from = compare.mergeBase ?? compare.baseOid;
  const files = new Map<string, PendingFile>();
  const listed = compare.files.slice(0, MAX_FILES);
  for (const entry of listed) {
    const diff = await ipc.compareFileDiff(
      repoPath,
      from,
      compare.headOid,
      entry.path,
      entry.oldPath,
      3,
    );
    collect(files, fileDiffToPatch(diff), {
      path: diff.path,
      oldPath: diff.oldPath,
      additions: diff.additions,
      deletions: diff.deletions,
      binary: diff.isBinary || diff.isImage,
    });
  }
  const truncatedFiles = compare.files.length - listed.length;
  return {
    label: `${base}...${headLabel}`,
    headSha: compare.headOid,
    files: flush(files),
    ...(truncatedFiles > 0 ? { truncatedFiles } : {}),
  };
}

export async function loadPullRequestReviewDiff(
  repoPath: string,
  remote: ForgeRemote,
  target: ReviewTarget,
): Promise<ReviewDiff> {
  const provider: ForgeProvider | null = forgeProviderFor(repoPath, remote);
  if (!provider || !target.pullRequest) {
    throw new Error('This remote does not support pull request reviews.');
  }
  const diff = await provider.pullRequestDiff(target.pullRequest.number);
  return {
    label: target.label,
    headSha: diff.headSha || target.headSha,
    files: diff.files.map((file) => ({
      path: file.path,
      oldPath: file.oldPath,
      patch: file.patch,
      additions: file.additions,
      deletions: file.deletions,
      binary: file.binary,
    })),
    ...(diff.diffRefs ? { diffRefs: diff.diffRefs } : {}),
    ...(diff.truncatedFiles ? { truncatedFiles: diff.truncatedFiles } : {}),
  };
}

export async function loadReviewDiff(
  repoPath: string,
  target: ReviewTarget,
  remote: ForgeRemote | null,
): Promise<ReviewDiff> {
  if (target.kind === 'pullRequest') {
    if (!remote) throw new Error('Connect a hosting account for this remote first.');
    return loadPullRequestReviewDiff(repoPath, remote, target);
  }
  if (target.kind === 'branch') {
    return loadBranchReviewDiff(repoPath, target.base ?? 'main', target.head ?? null, target.label);
  }
  return loadWorkingReviewDiff(repoPath, target.headSha, target.label);
}
