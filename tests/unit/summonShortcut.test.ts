import { describe, expect, it } from 'vitest';
import { sanitizeSummonShortcut } from '@/shared/summonShortcut';

describe('summon shortcuts', () => {
  it('accepts alt+shift digits and migrates legacy ctrl+shift', () => {
    expect(sanitizeSummonShortcut('alt+shift+5')).toBe('alt+shift+5');
    expect(sanitizeSummonShortcut('ctrl+shift+2')).toBe('alt+shift+2');
    expect(sanitizeSummonShortcut('meta+q')).toBe('');
  });
});
