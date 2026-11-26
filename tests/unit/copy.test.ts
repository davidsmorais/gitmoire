import { beforeEach, describe, expect, it, vi } from 'vitest';

const error = vi.fn();
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: (...args: unknown[]) => error(...args) }) }));

import { errorMessage, failToast, OPEN_WORKTREE_COPY, worktreePathFromError } from '@/shared/copy';

describe('failToast', () => {
  beforeEach(() => error.mockClear());

  it('keeps the action label and the underlying message', () => {
    failToast('Stage all', new Error('index locked'));
    expect(error).toHaveBeenCalledWith('Stage all failed — the spell fizzled: index locked');
  });

  it('falls back to a string for non-error rejections', () => {
    expect(errorMessage('boom')).toBe('boom');
    expect(errorMessage(null)).toBe('null');
  });

  it('shows server detail under the one-line push reason', () => {
    failToast('Push', {
      message: 'origin rejected your push',
      detail: 'branch main (protected branch hook declined)',
    });
    expect(error).toHaveBeenCalledWith('Push failed — origin rejected your push', {
      description: 'branch main (protected branch hook declined)',
    });
  });

  it('extracts the worktree path from a checkout refusal', () => {
    expect(
      worktreePathFromError(
        "'feature/datastudio-2' is already checked out in the worktree at /home/david/Projects/booker-blitz-ds2. Switch to that worktree to work on it, or check out a different branch here.",
      ),
    ).toBe('/home/david/Projects/booker-blitz-ds2');
    expect(
      worktreePathFromError(
        "'feature/one' is already checked out in C:\\Projects\\a worktree. Open that worktree instead, or pick another branch.",
      ),
    ).toBe('C:\\Projects\\a worktree');
    expect(worktreePathFromError('index locked')).toBeNull();
  });

  it('offers to open the worktree holding the branch', () => {
    failToast(
      'Checkout origin/feature/datastudio-2',
      new Error(
        "'feature/datastudio-2' is already checked out in the worktree at /home/david/Projects/booker-blitz-ds2. Switch to that worktree to work on it, or check out a different branch here.",
      ),
    );
    expect(error).toHaveBeenCalledWith(
      "Checkout origin/feature/datastudio-2 failed — the spell fizzled: 'feature/datastudio-2' is already checked out in the worktree at /home/david/Projects/booker-blitz-ds2. Switch to that worktree to work on it, or check out a different branch here.",
      { action: { label: OPEN_WORKTREE_COPY, onClick: expect.any(Function) } },
    );
  });
});
