import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkingStat } from '@darkmagicstudios/core';

const workingStat = vi.fn();
vi.mock('@/core/ipc', () => ({ ipc: { workingStat: (p: string) => workingStat(p) } }));

import {
  WORKING_STAT_INTERVAL_MS,
  refreshWorkingStat,
  resetWorkingStatCache,
  subscribeWorkingStat,
  useWorkingStatStore,
  workingStatKey,
} from '@/features/agents/useWorkingStat';

const stat = (additions: number): WorkingStat => ({ files: [], additions, deletions: 0 });

describe('working stat cache', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    workingStat.mockReset();
    resetWorkingStatCache();
  });
  afterEach(() => {
    resetWorkingStatCache();
    vi.useRealTimers();
  });

  it('normalizes path keys', () => {
    expect(workingStatKey('C:\\dev\\repo\\')).toBe('C:/dev/repo');
  });

  it('dedupes in-flight requests for the same path', async () => {
    workingStat.mockResolvedValue(stat(3));
    await Promise.all([refreshWorkingStat('/r'), refreshWorkingStat('\\r\\')]);
    expect(workingStat).toHaveBeenCalledTimes(1);
    expect(useWorkingStatStore.getState().entries['/r'].stat?.additions).toBe(3);
  });

  it('stores errors and keeps the previous stat', async () => {
    workingStat.mockResolvedValueOnce(stat(1)).mockRejectedValueOnce(new Error('boom'));
    await refreshWorkingStat('/r');
    await refreshWorkingStat('/r');
    const entry = useWorkingStatStore.getState().entries['/r'];
    expect(entry.error).toBe('boom');
    expect(entry.stat?.additions).toBe(1);
  });

  it('polls only while subscribed', async () => {
    workingStat.mockResolvedValue(stat(1));
    const release = subscribeWorkingStat('/r');
    await vi.advanceTimersByTimeAsync(0);
    expect(workingStat).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(WORKING_STAT_INTERVAL_MS);
    expect(workingStat).toHaveBeenCalledTimes(2);
    release();
    await vi.advanceTimersByTimeAsync(WORKING_STAT_INTERVAL_MS * 3);
    expect(workingStat).toHaveBeenCalledTimes(2);
  });

  it('keeps polling until the last subscriber leaves', async () => {
    workingStat.mockResolvedValue(stat(1));
    const a = subscribeWorkingStat('/r');
    const b = subscribeWorkingStat('/r');
    await vi.advanceTimersByTimeAsync(0);
    a();
    await vi.advanceTimersByTimeAsync(WORKING_STAT_INTERVAL_MS);
    expect(workingStat).toHaveBeenCalledTimes(2);
    b();
    await vi.advanceTimersByTimeAsync(WORKING_STAT_INTERVAL_MS * 2);
    expect(workingStat).toHaveBeenCalledTimes(2);
  });

  it('drops the cached entry once the last subscriber leaves', async () => {
    workingStat.mockResolvedValue(stat(1));
    const off = subscribeWorkingStat('/gone');
    await vi.advanceTimersByTimeAsync(0);
    expect(useWorkingStatStore.getState().entries['/gone']?.stat).not.toBeNull();
    off();
    expect(useWorkingStatStore.getState().entries['/gone']).toBeUndefined();
  });
});
