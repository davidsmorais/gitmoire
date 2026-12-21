import { describe, expect, it } from 'vitest';
import { RESET_CHORD_TIMEOUT_MS, resetChordMode } from '@/shared/resetChord';
import { binding, bindingCaps } from '@/shared/keymap';

describe('reset chord mode', () => {
  it('maps h s and m to the reset modes after the r prefix', () => {
    expect(resetChordMode('h')).toBe('hard');
    expect(resetChordMode('s')).toBe('soft');
    expect(resetChordMode('m')).toBe('mixed');
    expect(resetChordMode('H')).toBe('hard');
    expect(resetChordMode('S')).toBe('soft');
    expect(resetChordMode('M')).toBe('mixed');
  });

  it('ignores every other key', () => {
    expect(resetChordMode('r')).toBeNull();
    expect(resetChordMode('x')).toBeNull();
    expect(resetChordMode('Escape')).toBeNull();
    expect(resetChordMode('Enter')).toBeNull();
    expect(resetChordMode('')).toBeNull();
  });

  it('arms for a short window only', () => {
    expect(RESET_CHORD_TIMEOUT_MS).toBeGreaterThan(0);
    expect(RESET_CHORD_TIMEOUT_MS).toBeLessThanOrEqual(3000);
  });
});

describe('reset chord keymap entries', () => {
  it('renders R then H S M key caps for the menu shortcuts', () => {
    expect(bindingCaps(binding('git.resetHard'))).toEqual([['R', '›', 'H']]);
    expect(bindingCaps(binding('git.resetSoft'))).toEqual([['R', '›', 'S']]);
    expect(bindingCaps(binding('git.resetMixed'))).toEqual([['R', '›', 'M']]);
  });

  it('binds stage all and push to ctrl combos', () => {
    expect(binding('git.stageAll').keys).toEqual(['ctrl+a']);
    expect(binding('git.push').keys).toEqual(['ctrl+p']);
    expect(binding('git.forcePush').keys).toEqual(['shift+p']);
  });
});
