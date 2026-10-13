import { describe, expect, it } from 'vitest';
import {
  linearIssuePrompt,
  linearPriorityLabel,
  mapLinearIssue,
  sortLinearIssues,
  slugifyLinearTitle,
  suggestLinearBranchName,
  type LinearIssue,
} from '@darkmagicstudios/core';

function issue(partial: Partial<LinearIssue> & { id: string; identifier: string; title: string }): LinearIssue {
  return {
    description: '',
    priority: 0,
    url: '',
    branchName: '',
    stateName: '',
    stateType: 'unstarted',
    labels: [],
    projectId: null,
    updatedAt: 0,
    ...partial,
  };
}

describe('linear issues', () => {
  it('orders by priority rank then recency', () => {
    const low = issue({ id: '1', identifier: 'ENG-1', title: 'low', priority: 4, updatedAt: 300 });
    const urgent = issue({ id: '2', identifier: 'ENG-2', title: 'urgent', priority: 1, updatedAt: 100 });
    const none = issue({ id: '3', identifier: 'ENG-3', title: 'none', priority: 0, updatedAt: 999 });
    const high = issue({ id: '4', identifier: 'ENG-4', title: 'high', priority: 2, updatedAt: 50 });
    expect(sortLinearIssues([low, urgent, none, high]).map((entry) => entry.identifier)).toEqual([
      'ENG-2',
      'ENG-4',
      'ENG-1',
      'ENG-3',
    ]);
  });

  it('labels priorities', () => {
    expect(linearPriorityLabel(1)).toBe('Urgent');
    expect(linearPriorityLabel(4)).toBe('Low');
    expect(linearPriorityLabel(0)).toBe('No priority');
  });

  it('drops malformed issue nodes', () => {
    expect(mapLinearIssue({ title: 'missing ids' })).toBeNull();
    const mapped = mapLinearIssue({
      id: 'a',
      identifier: 'ENG-9',
      title: 'Fix it',
      priority: 2,
      url: 'https://linear.app/x/issue/ENG-9',
      state: { name: 'In Progress', type: 'started' },
      labels: { nodes: [{ name: 'bug' }] },
      project: { id: 'p1' },
      updatedAt: '2026-10-01T00:00:00Z',
    });
    expect(mapped?.stateType).toBe('started');
    expect(mapped?.labels).toEqual(['bug']);
  });

  it('suggests a branch name from the identifier and title', () => {
    const entry = issue({ id: '1', identifier: 'ENG-12', title: "Fix graph lanes' overlap!" });
    expect(suggestLinearBranchName(entry)).toBe('eng-12/fix-graph-lanes-overlap');
    expect(suggestLinearBranchName({ ...entry, branchName: 'custom/branch' })).toBe('custom/branch');
    expect(slugifyLinearTitle('!!!')).toBe('issue');
  });

  it('builds an unsubmitted agent prompt', () => {
    const entry = issue({
      id: '1',
      identifier: 'ENG-12',
      title: 'Fix graph lanes',
      description: 'Lanes overlap after octopus merges.',
      priority: 2,
      url: 'https://linear.app/x/issue/ENG-12',
      stateName: 'In Progress',
      labels: ['bug'],
    });
    const prompt = linearIssuePrompt(entry);
    expect(prompt).toContain('Work on Linear ENG-12: Fix graph lanes');
    expect(prompt).toContain('Priority: High');
    expect(prompt).toContain('Lanes overlap');
    expect(prompt).toContain('Linear: https://linear.app/x/issue/ENG-12');
    expect(prompt).not.toContain('\n\n\n');
  });
});
