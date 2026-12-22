import {
  LINEAR_KEY_PROVIDER,
  advanceLinearIssueToStarted,
  attachLinearIssueUrl,
  type LinearIssue,
} from '@darkmagicstudios/core';
import { toast } from 'sonner';
import { ipc, isTauri } from '@/core/ipc';
import { normalizeRepoPath } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';

function linearHttp() {
  return (request: Parameters<typeof ipc.httpRequest>[0]) => ipc.httpRequest(request);
}

async function readLinearKey(): Promise<string | null> {
  if (!isTauri()) return null;
  const key = await ipc.aiKeyGet(LINEAR_KEY_PROVIDER);
  return key?.trim() ? key : null;
}

function linearWritebackEnabled(): boolean {
  return useSettings.getState().linearWritebackEnabled;
}

export function linearBranchTrackingKey(mainRepoPath: string, branch: string): string {
  return `${normalizeRepoPath(mainRepoPath)}\0${branch.trim()}`;
}

export function recordLinearIssueBranch(mainRepoPath: string, branch: string, issue: Pick<LinearIssue, 'id' | 'identifier'>) {
  const key = linearBranchTrackingKey(mainRepoPath, branch);
  useSettings.getState().setLinearIssueForBranch(key, { issueId: issue.id, identifier: issue.identifier });
}

function linearWritebackFailure(label: string, error: unknown) {
  const message = (error as { message?: string }).message ?? String(error);
  toast.error(`${label} — ${message}`);
}

export function notifyLinearWorkStarted(issue: LinearIssue, mainRepoPath: string, branch: string) {
  const trimmedBranch = branch.trim();
  if (!mainRepoPath || !trimmedBranch) return;
  recordLinearIssueBranch(mainRepoPath, trimmedBranch, issue);
  if (!linearWritebackEnabled()) return;
  void (async () => {
    try {
      const apiKey = await readLinearKey();
      if (!apiKey) {
        linearWritebackFailure('Linear update', new Error('No API key saved — add one in Settings → Issues.'));
        return;
      }
      await advanceLinearIssueToStarted(linearHttp(), apiKey, issue.id, issue.stateType);
    } catch (error) {
      linearWritebackFailure('Linear update', error);
    }
  })();
}

export function notifyLinearPullRequestLinked(mainRepoPath: string, branch: string, prUrl: string, prTitle: string) {
  if (!linearWritebackEnabled()) return;
  const link = useSettings.getState().linearIssueForBranch(linearBranchTrackingKey(mainRepoPath, branch));
  if (!link) return;
  void (async () => {
    try {
      const apiKey = await readLinearKey();
      if (!apiKey) {
        linearWritebackFailure('Linear link', new Error('No API key saved — add one in Settings → Issues.'));
        return;
      }
      await attachLinearIssueUrl(linearHttp(), apiKey, link.issueId, prUrl, prTitle);
    } catch (error) {
      linearWritebackFailure('Linear link', error);
    }
  })();
}