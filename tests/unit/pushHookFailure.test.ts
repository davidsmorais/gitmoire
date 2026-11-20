import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

describe('push hook failure reporting', () => {
  const dispatchEvent = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    invoke.mockReset();
    dispatchEvent.mockClear();
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, dispatchEvent });
    vi.stubGlobal('CustomEvent', class {
      constructor(public type: string, public options: { detail: string }) {}
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('surfaces pre-push output while preserving the rejected operation', async () => {
    const error = { code: 'hook_failed', message: 'pre-push: rejected' };
    invoke.mockRejectedValue(error);
    const { ipc } = await import('@/core/ipc');
    await expect(ipc.push('/repo', 'origin', false, false, false)).rejects.toBe(error);
    expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({
      type: 'git-pre-push-failed', options: { detail: error.message },
    }));
  });

  it('does not report successful pushes or unrelated errors as hook failures', async () => {
    const { ipc } = await import('@/core/ipc');
    invoke.mockResolvedValue({ status: 'ok', message: 'pushed' });
    await ipc.push('/repo', 'origin', false, false, false);
    invoke.mockRejectedValue({ code: 'auth', message: 'denied' });
    await expect(ipc.pushTag('/repo', 'origin', 'v1')).rejects.toMatchObject({ code: 'auth' });
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('leaves commit hook failures to the existing commit dialog', async () => {
    const { ipc } = await import('@/core/ipc');
    invoke.mockRejectedValue({ code: 'hook_failed', message: 'commit hook' });
    await expect(ipc.commit('/repo', 'message', true)).rejects.toMatchObject({ code: 'hook_failed' });
    expect(dispatchEvent).not.toHaveBeenCalled();
  });
});
