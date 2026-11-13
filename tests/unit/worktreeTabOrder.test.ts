import { describe, expect, it } from 'vitest';
import { groupWorktreeTab, regroupWorktreeTabs } from '@/features/repository/worktreeTabOrder';

const paths = {
  main: '/code/app',
  second: '/code/other',
  sibling: '/wt/app/feature-a',
  worktree: '/wt/app/feature-b',
};

describe('groupWorktreeTab', () => {
  it('places a worktree right after the last tab of its repository', () => {
    const tabs = [paths.main, paths.sibling, paths.second, paths.worktree];
    const moved = groupWorktreeTab(tabs, paths.worktree, paths.main, {
      [paths.sibling]: paths.main,
      [paths.worktree]: paths.main,
    });
    expect(moved).toEqual([paths.main, paths.sibling, paths.worktree, paths.second]);
  });

  it('groups worktrees of the same repository even when the main tab is closed', () => {
    const tabs = [paths.second, paths.sibling, paths.worktree];
    const moved = groupWorktreeTab(tabs, paths.worktree, paths.main, {
      [paths.sibling]: paths.main,
      [paths.worktree]: paths.main,
    });
    expect(moved).toEqual([paths.second, paths.sibling, paths.worktree]);
  });

  it('leaves the order alone when no tab of the repository is open', () => {
    const tabs = [paths.second, paths.worktree];
    const moved = groupWorktreeTab(tabs, paths.worktree, paths.main, {});
    expect(moved).toEqual(tabs);
  });

  it('is a no-op when the worktree is not an open tab', () => {
    const tabs = [paths.main];
    expect(groupWorktreeTab(tabs, paths.worktree, paths.main, {})).toEqual(tabs);
  });
});

describe('regroupWorktreeTabs', () => {
  it('pulls every worktree next to its own repository', () => {
    const tabs = [paths.main, paths.worktree, paths.second, paths.sibling];
    const grouped = regroupWorktreeTabs(tabs, {
      [paths.sibling]: paths.main,
      [paths.worktree]: paths.main,
    });
    expect(grouped).toEqual([paths.main, paths.worktree, paths.sibling, paths.second]);
  });

  it('keeps plain repositories in their original order', () => {
    const tabs = [paths.second, paths.main];
    expect(regroupWorktreeTabs(tabs, {})).toEqual(tabs);
  });
});
