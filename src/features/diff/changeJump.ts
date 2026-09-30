import { scrollToFraction, type ChangeBlock } from './DiffMinimap';

export function jumpToChange(el: HTMLElement | null, blocks: readonly ChangeBlock[], direction: 1 | -1): void {
  if (!el || blocks.length === 0 || el.scrollHeight === 0) return;
  const current = (el.scrollTop + el.clientHeight * 0.35) / el.scrollHeight;
  const epsilon = 0.002;
  const next =
    direction === 1
      ? (blocks.find((b) => b.fraction > current + epsilon) ?? blocks[0])
      : ([...blocks].reverse().find((b) => b.fraction < current - epsilon) ?? blocks[blocks.length - 1]);
  scrollToFraction(el, next.fraction);
}

let activeJump: ((direction: 1 | -1) => void) | null = null;

export function registerChangeJump(jump: (direction: 1 | -1) => void): () => void {
  activeJump = jump;
  return () => {
    if (activeJump === jump) activeJump = null;
  };
}

export function jumpActiveChange(direction: 1 | -1): boolean {
  if (!activeJump) return false;
  activeJump(direction);
  return true;
}
