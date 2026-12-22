import type { HttpClient } from '../ai/types';
import { ForgeError } from '../forge/types';
import { linearQuery } from './client';

export interface LinearWorkflowState {
  id: string;
  name: string;
  type: string;
  position: number;
}

export function stateTypeAllowsAdvanceToStarted(rawType: string | undefined): boolean {
  return rawType === 'triage' || rawType === 'backlog' || rawType === 'unstarted';
}

export function pickTeamStartedStateId(states: LinearWorkflowState[]): string | null {
  const started = states.filter((state) => state.type === 'started' && state.id);
  if (started.length === 0) return null;
  return [...started].sort((a, b) => a.position - b.position)[0].id;
}

export function isGitHubPullRequestUrl(url: string): boolean {
  return /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(url.trim());
}

interface StateNodesPage {
  nodes?: Array<{ id?: string; name?: string; type?: string; position?: number }>;
  pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
}

interface IssueStatesSlice {
  issue: {
    state?: { type?: string } | null;
    team?: { states?: StateNodesPage } | null;
  } | null;
}

function mapStateNodes(nodes: StateNodesPage['nodes']): LinearWorkflowState[] {
  return (nodes ?? [])
    .filter((node) => node.id && node.name && node.type && typeof node.position === 'number')
    .map((node) => ({
      id: node.id as string,
      name: node.name as string,
      type: node.type as string,
      position: node.position as number,
    }));
}

function assertMutationSuccess(label: string, success: boolean | undefined): void {
  if (success === true) return;
  throw new ForgeError(label, 'linear');
}

export async function fetchLinearIssueTeamStates(
  http: HttpClient,
  apiKey: string,
  issueId: string,
): Promise<{ rawStateType: string | undefined; states: LinearWorkflowState[] }> {
  const states: LinearWorkflowState[] = [];
  let after: string | null = null;
  let rawStateType: string | undefined;
  for (;;) {
    const data: IssueStatesSlice = await linearQuery<IssueStatesSlice>(
      http,
      apiKey,
      `query IssueTeamStates($id: String!, $after: String) {
        issue(id: $id) {
          state { type }
          team {
            states(first: 50, after: $after) {
              nodes { id name type position }
              pageInfo { hasNextPage endCursor }
            }
          }
        }
      }`,
      { id: issueId, after },
    );
    if (rawStateType === undefined) {
      rawStateType = data.issue?.state?.type ?? undefined;
    }
    const page: StateNodesPage | undefined = data.issue?.team?.states;
    states.push(...mapStateNodes(page?.nodes));
    if (!page?.pageInfo?.hasNextPage || !page.pageInfo.endCursor) break;
    after = page.pageInfo.endCursor;
  }
  return { rawStateType, states };
}

export async function advanceLinearIssueToStarted(
  http: HttpClient,
  apiKey: string,
  issueId: string,
): Promise<'skipped' | 'updated'> {
  const { rawStateType, states } = await fetchLinearIssueTeamStates(http, apiKey, issueId);
  if (!stateTypeAllowsAdvanceToStarted(rawStateType)) return 'skipped';
  const stateId = pickTeamStartedStateId(states);
  if (!stateId) throw new ForgeError('No in-progress workflow state found for this Linear team.', 'linear');
  const data = await linearQuery<{ issueUpdate: { success: boolean } }>(
    http,
    apiKey,
    `mutation MoveIssueToStarted($id: String!, $stateId: String!) {
      issueUpdate(id: $id, input: { stateId: $stateId }) {
        success
      }
    }`,
    { id: issueId, stateId },
  );
  assertMutationSuccess('Linear could not update the issue state', data.issueUpdate?.success);
  return 'updated';
}

export async function attachLinearIssueUrl(
  http: HttpClient,
  apiKey: string,
  issueId: string,
  url: string,
  title: string,
): Promise<void> {
  const trimmed = url.trim();
  if (!trimmed) throw new ForgeError('Pull request URL is empty.', 'linear');
  if (isGitHubPullRequestUrl(trimmed)) {
    const data = await linearQuery<{ attachmentLinkGitHubPR: { success: boolean } }>(
      http,
      apiKey,
      `mutation AttachGitHubPR($issueId: String!, $url: String!, $title: String) {
        attachmentLinkGitHubPR(issueId: $issueId, url: $url, title: $title, linkKind: links) {
          success
        }
      }`,
      { issueId, url: trimmed, title: title.trim() || null },
    );
    assertMutationSuccess('Linear could not link the pull request', data.attachmentLinkGitHubPR?.success);
    return;
  }
  const data = await linearQuery<{ attachmentLinkURL: { success: boolean } }>(
    http,
    apiKey,
    `mutation AttachURL($issueId: String!, $url: String!, $title: String) {
      attachmentLinkURL(issueId: $issueId, url: $url, title: $title) {
        success
      }
    }`,
    { issueId, url: trimmed, title: title.trim() || null },
  );
  assertMutationSuccess('Linear could not link the pull request', data.attachmentLinkURL?.success);
}