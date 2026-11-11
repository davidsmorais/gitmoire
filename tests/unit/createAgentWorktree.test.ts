import { describe, expect, it, vi } from 'vitest';

vi.mock('@/core/ipc', () => ({ ipc: {} }));

import { repoLabel } from '@/features/worktrees/createAgentWorktree';

describe('repoLabel', () => {
  it('takes the last segment of a Windows path', () => {
    expect(repoLabel('C:\\dev\\gitmoire')).toBe('gitmoire');
    expect(repoLabel('C:\\dev\\gitmoire\\')).toBe('gitmoire');
  });

  it('takes the last segment of a POSIX path', () => {
    expect(repoLabel('/home/dev/gitmoire')).toBe('gitmoire');
    expect(repoLabel('/home/dev/gitmoire/')).toBe('gitmoire');
  });
});
