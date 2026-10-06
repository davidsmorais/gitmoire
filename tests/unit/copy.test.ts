import { beforeEach, describe, expect, it, vi } from 'vitest';

const error = vi.fn();
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: (...args: unknown[]) => error(...args) }) }));

import { errorMessage, failToast } from '@/shared/copy';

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
});
