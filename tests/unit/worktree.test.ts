import { describe, expect, it } from 'vitest';
import {
  joinPath,
  parentDirectory,
  shiftHexHue,
  suggestWorktreeLocation,
  suggestWorktreePath,
  worktreeBranchSlug,
  worktreeFolderName,
  worktreeGroupHueFor,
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

describe('worktreeBranchSlug', () => {
  it('keeps branch slashes out of the folder name', () => {
    expect(worktreeBranchSlug('agent/claude-1234')).toBe('agent-claude-1234');
  });

  it('is empty for a blank branch', () => {
    expect(worktreeBranchSlug('  ')).toBe('');
  });
});

describe('joinPath', () => {
  it('keeps the separator style of the parent', () => {
    expect(joinPath('/Users/me', 'app')).toBe('/Users/me/app');
    expect(joinPath('C:\\Users\\me\\', 'app')).toBe('C:\\Users\\me\\app');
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

describe('suggestWorktreeLocation', () => {
  it('groups worktrees under the repository inside the configured root', () => {
    expect(suggestWorktreeLocation('/Users/me/worktrees', '/Users/me/code/gitmoire', 'agent/claude-1234')).toBe(
      '/Users/me/worktrees/gitmoire/agent-claude-1234',
    );
  });

  it('keeps Windows separators inside a configured root', () => {
    expect(suggestWorktreeLocation('C:\\wt\\', 'C:\\dev\\gitmoire', 'feature/login')).toBe(
      'C:\\wt\\gitmoire\\feature-login',
    );
  });

  it('stays beside the repository when no root is configured', () => {
    expect(suggestWorktreeLocation(null, '/Users/me/code/gitmoire', 'agent/claude-1234')).toBe(
      '/Users/me/code/gitmoire-agent-claude-1234',
    );
    expect(suggestWorktreeLocation('  ', '/Users/me/code/gitmoire', 'main')).toBe(
      '/Users/me/code/gitmoire-main',
    );
  });

  it('falls back to the repository name when the branch slug is empty', () => {
    expect(suggestWorktreeLocation('/wt', '/code/app', '---')).toBe('/wt/app/app');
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

describe('worktreeGroupHueFor', () => {
  it('gives every worktree of a repository the same hue', () => {
    const main = '/Users/me/code/app';
    expect(worktreeGroupHueFor('/wt/app/feature-a', main)).toBe(worktreeGroupHueFor('/wt/app/feature-b', main));
  });

  it('derives the hue from the parent repository', () => {
    expect(worktreeGroupHueFor('/wt/app/feature-a', '/Users/me/code/app')).toBe(
      worktreeHueFor('/Users/me/code/app'),
    );
  });

  it('separates worktrees of different repositories', () => {
    expect(worktreeGroupHueFor('/wt/app/a', '/repo/app')).not.toBe(worktreeGroupHueFor('/wt/other/a', '/repo/other'));
  });

  it('falls back to the worktree path when the parent is unknown', () => {
    expect(worktreeGroupHueFor('/wt/app/a', null)).toBe(worktreeHueFor('/wt/app/a'));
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
