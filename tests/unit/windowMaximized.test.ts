import { describe, expect, it } from 'vitest';
import { shouldApplyMaximized } from '@/shared/windowMaximized';

describe('windowMaximized', () => {
  it('applies when the subscription is still active', () => {
    expect(shouldApplyMaximized(false, true)).toBe(true);
    expect(shouldApplyMaximized(false, false)).toBe(false);
  });

  it('drops updates after unmount', () => {
    expect(shouldApplyMaximized(true, true)).toBeNull();
  });
});