import type { HttpClient } from '../ai/types';
import { ForgeError } from '../forge/types';
import { linearQuery } from './client';
import type { LinearIssueStateType } from './types';

export interface LinearWorkflowState {
  id: string;
  name: string;
  type: string;
}

export function shouldSkipLinearStateAdvance(stateType: LinearIssueStateType): boolean {
  return stateType === 'started' || stateType === 'completed' || stateType === 'canceled';
}

export function pickTeamStartedStateId(states: LinearWorkflowState[]): string | null {
  const match = states.find((state) => state.type === 'started' && state.id);
  return match?.id ?? null;
}

export function isGitHubPullRequestUrl(url: string): boolean {
  return /^https:\/\/github\.com\/[^/]+\/[^/]+\/pull\/\d+/.test(url.trim());
}

interface TeamStatesData {
  issue: {
    state?: { type?: string } | null;
    team?: { states?: { nodes?: Array<{ id?: string; name?: string; type?: string }> } } | null;
  } | null;
}

export async function fetchLinearIssueTeamStates(
  http: HttpClient,
  apiKey: string,
  issueId: string,
): Promise<{ stateType: LinearIssueStateType; states: LinearWorkflowState[] }> {
  const data = await linearQuery<TeamStatesData>(
    http,
    apiKey,
    `query IssueTeamStates($id: String!) {
      issue(id: $id) {
        state { type }
        team {
          states {
            nodes { id name type }
          }
        }
      }
    }`,
    { id: issueId },
  );
  const nodes = data.issue?.team?.states?.nodes ?? [];
  const states = nodes
    .filter((node) => node.id && node.name && node.type)
    .map((node) => ({ id: node.id as string, name: node.name as string, type: node.type as string }));
  const rawType = data.issue?.state?.type;
  const stateType: LinearIssueStateType =
    rawType === 'backlog' || rawType === 'unstarted' || rawType === 'started' || rawType === 'completed' || rawType === 'canceled'
      ? rawType
      : 'unstarted';
  return { stateType, states };
}

export async function advanceLinearIssueToStarted(
  http: HttpClient,
  apiKey: string,
  issueId: string,
  knownStateType?: LinearIssueStateType,
): Promise<'skipped' | 'updated'> {
  if (knownStateType && shouldSkipLinearStateAdvance(knownStateType)) return 'skipped';
  const { stateType, states } = await fetchLinearIssueTeamStates(http, apiKey, issueId);
  if (shouldSkipLinearStateAdvance(stateType)) return 'skipped';
  const stateId = pickTeamStartedStateId(states);
  if (!stateId) throw new ForgeError('No in-progress workflow state found for this Linear team.', 'linear');
  await linearQuery<{ issueUpdate: { success: boolean } }>(
    http,
    apiKey,
    `mutation MoveIssueToStarted($id: String!, $stateId: String!) {
      issueUpdate(id: $id, input: { stateId: $stateId }) {
        success
      }
    }`,
    { id: issueId, stateId },
  );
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
    await linearQuery<{ attachmentLinkGitHubPR: { success: boolean } }>(
      http,
      apiKey,
      `mutation AttachGitHubPR($issueId: String!, $url: String!, $title: String) {
        attachmentLinkGitHubPR(issueId: $issueId, url: $url, title: $title, linkKind: links) {
          success
        }
      }`,
      { issueId, url: trimmed, title: title.trim() || null },
    );
    return;
  }
  await linearQuery<{ attachmentLinkURL: { success: boolean } }>(
    http,
    apiKey,
    `mutation AttachURL($issueId: String!, $url: String!, $title: String) {
      attachmentLinkURL(issueId: $issueId, url: $url, title: $title) {
        success
      }
    }`,
    { issueId, url: trimmed, title: title.trim() || null },
  );
}
