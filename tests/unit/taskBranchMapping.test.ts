import { describe, expect, it } from 'vitest';

describe('linearIssueForBranch guard', () => {
  it('returns null when the branch mapping is not a Linear task', async () => {
    const { useSettings } = await import('@/features/settings/store');
    const key = '/repo\0feature/tasks-md';
    useSettings.getState().setTaskBranchFor(key, {
      provider: 'tasks-md',
      taskId: 'alpha',
      key: null,
      linkedAt: Date.now(),
    });
    expect(useSettings.getState().linearIssueForBranch(key)).toBeNull();
    useSettings.getState().setTaskBranchFor(key, null);
  });
});
