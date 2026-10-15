import { describe, expect, it, vi } from 'vitest';

vi.mock('@/features/settings/store', () => ({ useSettings: { getState: () => ({ reduceMotion: true }) } }));

import { jumpActiveChange, jumpToChange } from '@/features/diff/changeJump';
import { stepOpenDiffChange } from '@/features/diff/changeNav';

const blocks = [
  { fraction: 0.1, kind: 'addition' as const, start: 1, end: 1 },
  { fraction: 0.5, kind: 'deletion' as const, start: 5, end: 5 },
  { fraction: 0.8, kind: 'mixed' as const, start: 8, end: 8 },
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
    expect(jumpToChange(el, [], 1)).toBeNull();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

describe('active change jump', () => {
  it('reports false until a diff panel registers arrow stepping', () => {
    expect(jumpActiveChange(1)).toBe(false);
    expect(stepOpenDiffChange(1)).toBe('none');
  });
});
