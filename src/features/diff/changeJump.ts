export { jumpToChange } from './changeNav';
import { stepOpenDiffChange, type JumpDirection } from './changeNav';

export function jumpActiveChange(direction: JumpDirection): boolean {
  return stepOpenDiffChange(direction) === 'stepped';
}
