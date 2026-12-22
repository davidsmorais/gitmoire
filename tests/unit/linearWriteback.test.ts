import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { HttpClient } from '@darkmagicstudios/core';
import {
  advanceLinearIssueToStarted,
  attachLinearIssueUrl,
  pickTeamStartedStateId,
  shouldSkipLinearStateAdvance,
  type LinearIssue,
} from '@darkmagicstudios/core';

function mockHttp(handler: (body: string) => { status: number; body: string }): HttpClient {
  return async (request) => handler(request.body ?? '');
}

const issue: Pick<LinearIssue, 'id' | 'identifier' | 'stateType'> = {
  id: 'issue-uuid',
  identifier: 'ENG-12',
  stateType: 'unstarted',
};

describe('linear writeback helpers', () => {
  it('skips state advance for started, completed, and canceled', () => {
    expect(shouldSkipLinearStateAdvance('started')).toBe(true);
    expect(shouldSkipLinearStateAdvance('completed')).toBe(true);
    expect(shouldSkipLinearStateAdvance('canceled')).toBe(true);
    expect(shouldSkipLinearStateAdvance('unstarted')).toBe(false);
    expect(shouldSkipLinearStateAdvance('backlog')).toBe(false);
  });

  it('picks the team workflow state with type started', () => {
    expect(
      pickTeamStartedStateId([
        { id: 'a', name: 'Todo', type: 'unstarted' },
        { id: 'b', name: 'Doing', type: 'started' },
      ]),
    ).toBe('b');
    expect(pickTeamStartedStateId([{ id: 'a', name: 'Todo', type: 'unstarted' }])).toBeNull();
  });

  it('does not call issueUpdate when issue is already started', async () => {
    const calls: string[] = [];
    const http = mockHttp((body) => {
      calls.push(body);
      return { status: 200, body: JSON.stringify({ data: {} }) };
    });
    const result = await advanceLinearIssueToStarted(http, 'key', issue.id, 'started');
    expect(result).toBe('skipped');
    expect(calls).toHaveLength(0);
  });

  it('issues issueUpdate with a started state id from the team', async () => {
    const calls: string[] = [];
    const http = mockHttp((body) => {
      calls.push(body);
      if (body.includes('IssueTeamStates')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              issue: {
                state: { type: 'unstarted' },
                team: { states: { nodes: [{ id: 'state-started', name: 'In progress', type: 'started' }] } },
              },
            },
          }),
        };
      }
      return { status: 200, body: JSON.stringify({ data: { issueUpdate: { success: true } } }) };
    });
    const result = await advanceLinearIssueToStarted(http, 'key', issue.id, 'unstarted');
    expect(result).toBe('updated');
    expect(calls.some((entry) => entry.includes('issueUpdate') && entry.includes('state-started'))).toBe(true);
  });

  it('uses attachmentLinkGitHubPR for GitHub pull request urls', async () => {
    const calls: string[] = [];
    const http = mockHttp((body) => {
      calls.push(body);
      return { status: 200, body: JSON.stringify({ data: { attachmentLinkGitHubPR: { success: true } } }) };
    });
    await attachLinearIssueUrl(
      http,
      'key',
      issue.id,
      'https://github.com/acme/repo/pull/42',
      'Fix lanes (#42)',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('attachmentLinkGitHubPR');
  });
});

const settingsState = vi.hoisted(() => ({
  linearWritebackEnabled: false,
  linearIssueByBranchKey: {} as Record<string, { issueId: string; identifier: string }>,
  setLinearIssueForBranch: vi.fn((key: string, ref: { issueId: string; identifier: string } | null) => {
    if (ref === null) delete settingsState.linearIssueByBranchKey[key];
    else settingsState.linearIssueByBranchKey[key] = ref;
  }),
  linearIssueForBranch: (key: string) => settingsState.linearIssueByBranchKey[key] ?? null,
}));

vi.mock('@/features/settings/store', () => ({
  useSettings: {
    getState: () => settingsState,
  },
}));

const httpRequest = vi.hoisted(() => vi.fn());

vi.mock('@/core/ipc', () => ({
  ipc: { httpRequest, aiKeyGet: async () => 'lin_api_test' },
  isTauri: () => true,
}));

describe('linear writeback actions', () => {
  beforeEach(() => {
    settingsState.linearWritebackEnabled = false;
    settingsState.linearIssueByBranchKey = {};
    settingsState.setLinearIssueForBranch.mockClear();
    httpRequest.mockReset();
  });

  it('records branch mapping without http when writeback is off', async () => {
    const { notifyLinearWorkStarted } = await import('@/features/linear/writebackActions');
    const fullIssue: LinearIssue = {
      id: 'issue-uuid',
      identifier: 'ENG-12',
      title: 'Fix',
      description: '',
      priority: 0,
      url: '',
      branchName: '',
      stateName: 'Todo',
      stateType: 'unstarted',
      labels: [],
      projectId: null,
      updatedAt: 0,
    };
    notifyLinearWorkStarted(fullIssue, '/repo/main', 'eng-12/fix');
    expect(settingsState.setLinearIssueForBranch).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('sends a mutation when writeback is on', async () => {
    settingsState.linearWritebackEnabled = true;
    httpRequest.mockImplementation(async () => ({
      status: 200,
      body: JSON.stringify({
        data: {
          issue: {
            state: { type: 'unstarted' },
            team: { states: { nodes: [{ id: 'state-started', name: 'In progress', type: 'started' }] } },
          },
        },
      }),
    }));
    const { notifyLinearWorkStarted } = await import('@/features/linear/writebackActions');
    const fullIssue: LinearIssue = {
      id: 'issue-uuid',
      identifier: 'ENG-12',
      title: 'Fix',
      description: '',
      priority: 0,
      url: '',
      branchName: '',
      stateName: 'Todo',
      stateType: 'unstarted',
      labels: [],
      projectId: null,
      updatedAt: 0,
    };
    notifyLinearWorkStarted(fullIssue, '/repo/main', 'eng-12/fix');
    await vi.waitFor(() => expect(httpRequest.mock.calls.length).toBeGreaterThan(0));
  });
});