import { describe, expect, it, vi } from 'vitest';
import { runWindowMaximizedSubscription } from '@/components/windowMaximizedSubscribe';

describe('runWindowMaximizedSubscription', () => {
  it('forwards maximize updates while active', async () => {
    const onChange = vi.fn();
    const stop = await runWindowMaximizedSubscription(
      onChange,
      () => false,
      async (listener) => {
        listener(true);
        return () => {};
      },
    );
    expect(onChange).toHaveBeenCalledWith(true);
    stop();
  });

  it('calls stop when cancelled before subscribe resolves', async () => {
    const stop = vi.fn();
    const onChange = vi.fn();
    let cancelled = false;
    const pending = runWindowMaximizedSubscription(
      onChange,
      () => cancelled,
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(stop), 20);
        }),
    );
    cancelled = true;
    const unlisten = await pending;
    expect(unlisten).toBe(stop);
    expect(stop).toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});