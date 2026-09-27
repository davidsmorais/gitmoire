import { describe, expect, it } from 'vitest';
import {
  parentDirectory,
  shiftHexHue,
  suggestWorktreePath,
  worktreeFolderName,
  worktreeHueFor,
  worktreeLogoFilter,
} from '@darkmagicstudios/core';

describe('worktreeFolderName', () => {
  it('joins the repository name with a slug of the branch', () => {
    expect(worktreeFolderName('gitmoire', 'feature/diff-viewer')).toBe('gitmoire-feature-diff-viewer');
  });

  it('strips refs/heads and collapses unsafe characters', () => {
    expect(worktreeFolderName('app', 'refs/heads/fix//weird name!')).toBe('app-fix-weird-name');
  });

  it('never yields a bare separator or an empty name', () => {
    expect(worktreeFolderName('app', '---')).toBe('app');
    expect(worktreeFolderName('', '')).toBe('worktree');
  });
});

describe('suggestWorktreePath', () => {
  it('places the folder beside the repository', () => {
    expect(suggestWorktreePath('/Users/me/code/', 'gitmoire', 'hotfix/login')).toBe(
      '/Users/me/code/gitmoire-hotfix-login',
    );
  });

  it('keeps Windows separators when the parent uses them', () => {
    expect(suggestWorktreePath('C:\\code\\', 'app', 'main')).toBe('C:\\code\\app-main');
  });
});

describe('parentDirectory', () => {
  it('returns the containing folder', () => {
    expect(parentDirectory('/Users/me/code/gitmoire')).toBe('/Users/me/code');
    expect(parentDirectory('/Users/me/code/gitmoire/')).toBe('/Users/me/code');
  });

  it('keeps a root-level path intact', () => {
    expect(parentDirectory('/repo')).toBe('/repo');
  });
});

describe('worktreeHueFor', () => {
  it('is deterministic and inside the hue wheel', () => {
    const first = worktreeHueFor('/Users/me/code/app-feature');
    expect(worktreeHueFor('/Users/me/code/app-feature')).toBe(first);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(360);
  });

  it('separates different worktree paths', () => {
    expect(worktreeHueFor('/repo/a')).not.toBe(worktreeHueFor('/repo/b'));
  });
});

describe('shiftHexHue', () => {
  it('rotates a saturated color by 180 degrees', () => {
    expect(shiftHexHue('#FF0000', 180)).toBe('#00FFFF');
  });

  it('leaves grays untouched and rejects invalid input', () => {
    expect(shiftHexHue('#808080', 90)).toBe('#808080');
    expect(shiftHexHue('not-a-color', 90)).toBeNull();
  });
});

describe('worktreeLogoFilter', () => {
  it('emits a hue-rotate filter', () => {
    expect(worktreeLogoFilter(120)).toBe('hue-rotate(120deg)');
  });
});
