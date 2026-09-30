import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/settings/store', () => ({ useSettings: { getState: () => ({ reduceMotion: true }) } }));

import { jumpActiveChange, jumpToChange, registerChangeJump } from '@/features/diff/changeJump';

const blocks = [
  { fraction: 0.1, kind: 'addition' as const },
  { fraction: 0.5, kind: 'deletion' as const },
  { fraction: 0.8, kind: 'mixed' as const },
];

function scroller(scrollTop: number) {
  const scrollTo = vi.fn();
  const el = { scrollTop, clientHeight: 100, scrollHeight: 1000, scrollTo } as unknown as HTMLElement;
  return { el, scrollTo };
}

describe('jumpToChange', () => {
  it('goes to the next block below the viewport focus line', () => {
    const { el, scrollTo } = scroller(0);
    jumpToChange(el, blocks, 1);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0.1 * 1000 - 35 }));
  });

  it('wraps to the first block after the last', () => {
    const { el, scrollTo } = scroller(900);
    jumpToChange(el, blocks, 1);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 65 }));
  });

  it('wraps to the last block before the first', () => {
    const { el, scrollTo } = scroller(0);
    jumpToChange(el, blocks, -1);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0.8 * 1000 - 35 }));
  });

  it('does nothing without blocks', () => {
    const { el, scrollTo } = scroller(0);
    jumpToChange(el, [], 1);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('active change jump', () => {
  it('reports false until a jump is registered, then forwards the direction', () => {
    expect(jumpActiveChange(1)).toBe(false);
    const jump = vi.fn();
    const unregister = registerChangeJump(jump);
    expect(jumpActiveChange(-1)).toBe(true);
    expect(jump).toHaveBeenCalledWith(-1);
    unregister();
    expect(jumpActiveChange(1)).toBe(false);
  });
});
