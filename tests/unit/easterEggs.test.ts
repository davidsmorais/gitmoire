import { beforeEach, describe, expect, it, vi } from 'vitest';

const toastMock = vi.fn();
vi.mock('sonner', () => ({ toast: (...args: unknown[]) => toastMock(...args) }));

import { celebrateCommit, commitFlourish, isWitchingHour } from '@/shared/easterEggs';

const at = (hour: number) => new Date(2026, 9, 6, hour, 30);

describe('witching hour', () => {
  it('covers midnight until 3am only', () => {
    expect(isWitchingHour(at(0))).toBe(true);
    expect(isWitchingHour(at(2))).toBe(true);
    expect(isWitchingHour(at(3))).toBe(false);
    expect(isWitchingHour(at(14))).toBe(false);
  });
});

describe('commitFlourish', () => {
  it('stays quiet on an ordinary commit', () => {
    expect(commitFlourish(4, at(14))).toBeNull();
  });

  it('marks the thirteenth commit, even in the witching hour', () => {
    expect(commitFlourish(13, at(14))).toContain('Thirteen');
    expect(commitFlourish(13, at(1))).toContain('Thirteen');
  });

  it('marks late-night commits', () => {
    expect(commitFlourish(2, at(1))).toContain('witching hour');
  });
});

describe('celebrateCommit', () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    toastMock.mockClear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });
  });

  it('toasts on the thirteenth commit of the day only', () => {
    for (let i = 0; i < 12; i++) celebrateCommit(at(14));
    expect(toastMock).not.toHaveBeenCalled();
    celebrateCommit(at(14));
    expect(toastMock).toHaveBeenCalledTimes(1);
    celebrateCommit(at(14));
    expect(toastMock).toHaveBeenCalledTimes(1);
  });

  it('resets the count on a new day', () => {
    for (let i = 0; i < 12; i++) celebrateCommit(at(14));
    celebrateCommit(new Date(2026, 9, 7, 14));
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('survives unavailable storage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => celebrateCommit(at(1))).not.toThrow();
    expect(toastMock).toHaveBeenCalledTimes(1);
  });
});
