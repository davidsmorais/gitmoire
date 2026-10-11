import { describe, expect, it } from 'vitest';
import { compareVersions, isNewerVersion } from '@/features/updater/releases';

describe('compareVersions', () => {
  it('orders semver triples', () => {
    expect(compareVersions('0.8.0', '0.7.9')).toBe(1);
    expect(compareVersions('0.7.9', '0.8.0')).toBe(-1);
    expect(compareVersions('0.8.0', '0.8.0')).toBe(0);
  });

  it('ignores a leading v', () => {
    expect(compareVersions('v0.8.1', '0.8.0')).toBe(1);
    expect(compareVersions('0.8.0', 'v0.8.1')).toBe(-1);
  });

  it('handles different lengths', () => {
    expect(compareVersions('0.8', '0.8.0')).toBe(0);
    expect(compareVersions('0.8.1', '0.8')).toBe(1);
  });
});

describe('isNewerVersion', () => {
  it('detects newer releases', () => {
    expect(isNewerVersion('0.8.1', '0.8.0')).toBe(true);
    expect(isNewerVersion('0.8.0', '0.8.0')).toBe(false);
    expect(isNewerVersion('0.7.9', '0.8.0')).toBe(false);
  });

  it('rejects blanks', () => {
    expect(isNewerVersion('', '0.8.0')).toBe(false);
    expect(isNewerVersion('0.8.1', '')).toBe(false);
  });
});
