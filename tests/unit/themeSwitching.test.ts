import { afterEach, describe, expect, it, vi } from 'vitest';

class MockClassList {
  private classes = new Set<string>();
  add(...tokens: string[]) {
    for (const t of tokens) this.classes.add(t);
  }
  remove(...tokens: string[]) {
    for (const t of tokens) this.classes.delete(t);
  }
  toggle(token: string, force?: boolean) {
    if (force) this.classes.add(token);
    else this.classes.delete(token);
    return !!force;
  }
  contains(token: string) {
    return this.classes.has(token);
  }
  [Symbol.iterator]() {
    return this.classes.values();
  }
}

const classList = new MockClassList();

vi.mock('@/features/settings/omarchy', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/settings/omarchy')>()),
  clearOmarchyVars: () => {
    throw new Error('boom');
  },
}));

(globalThis as unknown as { document: unknown }).document = {
  documentElement: { classList, style: { setProperty: () => {}, removeProperty: () => {} }, offsetHeight: 0 },
};

import { applyTheme } from '@/features/settings/store';

describe('applyTheme', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('removes theme-switching even when applying the theme classes throws', () => {
    const queue: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      queue.push(cb);
      return queue.length;
    });
    expect(() => applyTheme('dark-magic')).toThrow('boom');
    expect(classList.contains('theme-switching')).toBe(true);
    while (queue.length) queue.shift()?.();
    expect(classList.contains('theme-switching')).toBe(false);
  });
});
