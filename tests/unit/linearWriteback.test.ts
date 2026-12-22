import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { HttpClient } from '@darkmagicstudios/core';
import {
  advanceLinearIssueToStarted,
  attachLinearIssueUrl,
  pickTeamStartedStateId,
  stateTypeAllowsAdvanceToStarted,
  type LinearIssue,
} from '@darkmagicstudios/core';
function mockHttp(handler: (body: string) => { status: number; body: string }): HttpClient {
  return async (request) => handler(request.body ?? '');
}

const issueId = 'issue-uuid';

describe('linear writeback helpers', () => {
  it('allows advance only from triage, backlog, and unstarted', () => {
    expect(stateTypeAllowsAdvanceToStarted('triage')).toBe(true);
    expect(stateTypeAllowsAdvanceToStarted('backlog')).toBe(true);
    expect(stateTypeAllowsAdvanceToStarted('unstarted')).toBe(true);
    expect(stateTypeAllowsAdvanceToStarted('started')).toBe(false);
    expect(stateTypeAllowsAdvanceToStarted('completed')).toBe(false);
    expect(stateTypeAllowsAdvanceToStarted('duplicate')).toBe(false);
    expect(stateTypeAllowsAdvanceToStarted(undefined)).toBe(false);
  });

  it('picks the lowest-position started workflow state', () => {
    expect(
      pickTeamStartedStateId([
        { id: 'review', name: 'In review', type: 'started', position: 8 },
        { id: 'doing', name: 'In progress', type: 'started', position: 2 },
        { id: 'todo', name: 'Todo', type: 'unstarted', position: 1 },
      ]),
    ).toBe('doing');
  });

  it('skips advance when the live state type is not pre-started', async () => {
    const calls: string[] = [];
    const http = mockHttp((body) => {
      calls.push(body);
      return {
        status: 200,
        body: JSON.stringify({
          data: {
            issue: {
              state: { type: 'started' },
              team: { states: { nodes: [], pageInfo: { hasNextPage: false } } },
            },
          },
        }),
      };
    });
    const result = await advanceLinearIssueToStarted(http, 'key', issueId);
    expect(result).toBe('skipped');
    expect(calls.filter((entry) => entry.includes('issueUpdate'))).toHaveLength(0);
  });

  it('issues issueUpdate with the lowest-position started state id', async () => {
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
                team: {
                  states: {
                    nodes: [
                      { id: 'state-review', name: 'In review', type: 'started', position: 5 },
                      { id: 'state-started', name: 'In progress', type: 'started', position: 1 },
                    ],
                    pageInfo: { hasNextPage: false },
                  },
                },
              },
            },
          }),
        };
      }
      return { status: 200, body: JSON.stringify({ data: { issueUpdate: { success: true } } }) };
    });
    const result = await advanceLinearIssueToStarted(http, 'key', issueId);
    expect(result).toBe('updated');
    const update = calls.find((entry) => entry.includes('issueUpdate'));
    expect(update).toContain('state-started');
    expect(update).not.toContain('state-review');
  });

  it('paginates team states when the first page is not complete', async () => {
    let page = 0;
    const http = mockHttp((body) => {
      page += 1;
      if (page === 1) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              issue: {
                state: { type: 'unstarted' },
                team: {
                  states: {
                    nodes: [{ id: 'state-review', name: 'In review', type: 'started', position: 9 }],
                    pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
                  },
                },
              },
            },
          }),
        };
      }
      if (body.includes('IssueTeamStates')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              issue: {
                state: { type: 'unstarted' },
                team: {
                  states: {
                    nodes: [{ id: 'state-started', name: 'In progress', type: 'started', position: 2 }],
                    pageInfo: { hasNextPage: false },
                  },
                },
              },
            },
          }),
        };
      }
      return { status: 200, body: JSON.stringify({ data: { issueUpdate: { success: true } } }) };
    });
    const result = await advanceLinearIssueToStarted(http, 'key', issueId);
    expect(result).toBe('updated');
    expect(page).toBeGreaterThanOrEqual(2);
  });

  it('rejects issueUpdate when success is false', async () => {
    const http = mockHttp((body) => {
      if (body.includes('IssueTeamStates')) {
        return {
          status: 200,
          body: JSON.stringify({
            data: {
              issue: {
                state: { type: 'unstarted' },
                team: {
                  states: {
                    nodes: [{ id: 'state-started', name: 'In progress', type: 'started', position: 1 }],
                    pageInfo: { hasNextPage: false },
                  },
                },
              },
            },
          }),
        };
      }
      return { status: 200, body: JSON.stringify({ data: { issueUpdate: { success: false } } }) };
    });
    await expect(advanceLinearIssueToStarted(http, 'key', issueId)).rejects.toThrow(/update the issue state/i);
  });

  it('uses attachmentLinkGitHubPR for GitHub pull request urls', async () => {
    const calls: string[] = [];
    const http = mockHttp((body) => {
      calls.push(body);
      return { status: 200, body: JSON.stringify({ data: { attachmentLinkGitHubPR: { success: true } } }) };
    });
    await attachLinearIssueUrl(http, 'key', issueId, 'https://github.com/acme/repo/pull/42', 'Fix lanes (#42)');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('attachmentLinkGitHubPR');
  });

  it('uses attachmentLinkURL for non-GitHub urls', async () => {
    const calls: string[] = [];
    const http = mockHttp((body) => {
      calls.push(body);
      return { status: 200, body: JSON.stringify({ data: { attachmentLinkURL: { success: true } } }) };
    });
    await attachLinearIssueUrl(http, 'key', issueId, 'https://gitlab.com/acme/repo/-/merge_requests/7', 'MR 7');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain('attachmentLinkURL');
  });
});

describe('linear branch mapping persistence', () => {
  it('survives sanitizeLinearBranchIssues', async () => {
    const { sanitizeLinearBranchIssues } = await vi.importActual<typeof import('@/features/settings/store')>(
      '@/features/settings/store',
    );
    const raw = {
      '/repo/main\0eng-12/fix': { issueId: 'issue-1', identifier: 'ENG-12', linkedAt: 1_700_000_000_000 },
    };
    const sanitized = sanitizeLinearBranchIssues(raw);
    expect(sanitized['/repo/main\0eng-12/fix']).toEqual({
      provider: 'linear',
      taskId: 'issue-1',
      key: 'ENG-12',
      issueId: 'issue-1',
      identifier: 'ENG-12',
      linkedAt: 1_700_000_000_000,
    });
  });
});

const settingsState = vi.hoisted(() => ({
  linearWritebackEnabled: false,
  linearIssueByBranchKey: {} as Record<
    string,
    { provider: string; taskId: string; key: string | null; issueId: string; identifier: string; linkedAt: number }
  >,
  setTaskBranchFor: vi.fn(
    (
      key: string,
      ref: { provider: string; taskId: string; key: string | null; linkedAt: number } | null,
    ) => {
      if (ref === null) delete settingsState.linearIssueByBranchKey[key];
      else
        settingsState.linearIssueByBranchKey[key] = {
          ...ref,
          issueId: ref.taskId,
          identifier: ref.key ?? ref.taskId,
        };
    },
  ),
  setLinearIssueForBranch: vi.fn((key: string, ref: { issueId: string; identifier: string; linkedAt: number } | null) => {
    settingsState.setTaskBranchFor(
      key,
      ref
        ? {
            provider: 'linear',
            taskId: ref.issueId,
            key: ref.identifier,
            linkedAt: ref.linkedAt,
          }
        : null,
    );
  }),
  linearIssueForBranch: (key: string) => {
    const entry = settingsState.linearIssueByBranchKey[key];
    if (!entry || entry.provider !== 'linear') return null;
    return entry;
  },
}));

vi.mock('@/features/settings/store', () => ({
  useSettings: {
    getState: () => settingsState,
  },
}));

const httpRequest = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock('sonner', () => ({
  toast: { error: toastError },
}));

vi.mock('@/core/ipc', () => ({
  ipc: { httpRequest, aiKeyGet: async () => 'lin_api_test' },
  isTauri: () => true,
}));

const fullIssue: LinearIssue = {
  id: issueId,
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

function teamStatesResponse(stateType: string) {
  return {
    status: 200,
    body: JSON.stringify({
      data: {
        issue: {
          state: { type: stateType },
          team: {
            states: {
              nodes: [{ id: 'state-started', name: 'In progress', type: 'started', position: 1 }],
              pageInfo: { hasNextPage: false },
            },
          },
        },
      },
    }),
  };
}

describe('linear writeback actions', () => {
  beforeEach(() => {
    settingsState.linearWritebackEnabled = false;
    settingsState.linearIssueByBranchKey = {};
    settingsState.setTaskBranchFor.mockClear();
    httpRequest.mockReset();
    toastError.mockReset();
    vi.resetModules();
  });

  it('records branch mapping without http when writeback is off', async () => {
    const { notifyLinearWorkStarted } = await import('@/features/linear/writebackActions');
    notifyLinearWorkStarted(fullIssue, '/repo/main', 'eng-12/fix');
    expect(settingsState.setTaskBranchFor).toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('sends issueUpdate with the started state id when writeback is on', async () => {
    settingsState.linearWritebackEnabled = true;
    httpRequest.mockImplementation(async (request) => {
      const body = request.body ?? '';
      if (body.includes('IssueTeamStates')) return teamStatesResponse('unstarted');
      if (body.includes('issueUpdate')) {
        return { status: 200, body: JSON.stringify({ data: { issueUpdate: { success: true } } }) };
      }
      return teamStatesResponse('unstarted');
    });
    const { notifyLinearWorkStarted } = await import('@/features/linear/writebackActions');
    notifyLinearWorkStarted(fullIssue, '/repo/main', 'eng-12/fix');
    await vi.waitFor(() => {
      const update = httpRequest.mock.calls.find(([request]) => (request.body ?? '').includes('issueUpdate'));
      expect(update).toBeTruthy();
      expect(update?.[0].body).toContain('state-started');
    });
  });

  it('does not record mapping when recordBranchMapping is false', async () => {
    const { notifyLinearWorkStarted, isLikelyDefaultBranch } = await import('@/features/linear/writebackActions');
    expect(isLikelyDefaultBranch('main')).toBe(true);
    notifyLinearWorkStarted(fullIssue, '/repo/main', 'main', { recordBranchMapping: false });
    expect(settingsState.setTaskBranchFor).not.toHaveBeenCalled();
  });

  it('links a pull request when writeback is on and a mapping exists', async () => {
    settingsState.linearWritebackEnabled = true;
    settingsState.linearIssueByBranchKey['/repo/main\0eng-12/fix'] = {
      provider: 'linear',
      taskId: issueId,
      key: 'ENG-12',
      issueId,
      identifier: 'ENG-12',
      linkedAt: 1,
    };
    httpRequest.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ data: { attachmentLinkGitHubPR: { success: true } } }),
    });
    const { notifyLinearPullRequestLinked } = await import('@/features/linear/writebackActions');
    notifyLinearPullRequestLinked('/repo/main', 'eng-12/fix', 'https://github.com/acme/repo/pull/9', 'Title (#9)');
    await vi.waitFor(() => expect(httpRequest).toHaveBeenCalled());
    expect(httpRequest.mock.calls[0][0].body).toContain('attachmentLinkGitHubPR');
  });

  it('does not link a pull request when writeback is off even with a mapping', async () => {
    settingsState.linearWritebackEnabled = false;
    settingsState.linearIssueByBranchKey['/repo/main\0eng-12/fix'] = {
      provider: 'linear',
      taskId: issueId,
      key: 'ENG-12',
      issueId,
      identifier: 'ENG-12',
      linkedAt: 1,
    };
    const { notifyLinearPullRequestLinked } = await import('@/features/linear/writebackActions');
    notifyLinearPullRequestLinked('/repo/main', 'eng-12/fix', 'https://github.com/acme/repo/pull/9', 'Title');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('does not link a pull request when no mapping exists', async () => {
    settingsState.linearWritebackEnabled = true;
    const { notifyLinearPullRequestLinked } = await import('@/features/linear/writebackActions');
    notifyLinearPullRequestLinked('/repo/main', 'missing-branch', 'https://github.com/acme/repo/pull/9', 'Title');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('toasts and does not throw when the attachment request is rejected', async () => {
    settingsState.linearWritebackEnabled = true;
    settingsState.linearIssueByBranchKey['/repo/main\0eng-12/fix'] = {
      provider: 'linear',
      taskId: issueId,
      key: 'ENG-12',
      issueId,
      identifier: 'ENG-12',
      linkedAt: 1,
    };
    httpRequest.mockResolvedValue({
      status: 200,
      body: JSON.stringify({ data: { attachmentLinkURL: { success: false } } }),
    });
    const { notifyLinearPullRequestLinked } = await import('@/features/linear/writebackActions');
    await expect(
      (async () => {
        notifyLinearPullRequestLinked(
          '/repo/main',
          'eng-12/fix',
          'https://gitlab.com/acme/repo/-/merge_requests/1',
          'MR',
        );
        await vi.waitFor(() => expect(toastError).toHaveBeenCalled());
      })(),
    ).resolves.toBeUndefined();
  });

  it('clears mapping via clearLinearBranchMapping', async () => {
    const { clearLinearBranchMapping } = await import('@/features/linear/writebackActions');
    clearLinearBranchMapping('/repo/main', 'feature/x');
    expect(settingsState.setTaskBranchFor).toHaveBeenCalledWith(
      expect.stringContaining('feature/x'),
      null,
    );
  });
});