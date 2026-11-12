import { describe, expect, it } from 'vitest';
import {
  repoSessionScope,
  sessionInRepoScope,
  sessionsInRepoScope,
  worktreeForSession,
} from '@/features/agents/repoScope';

const MAIN = 'C:\\dev\\gitmoire';
const AGENT_WORKTREE = 'C:\\dev\\gitmoire-agent-planner-1a2b';
const DIALOG_WORKTREE = 'C:\\dev\\other\\gitmoire-feature-x';

const scope = repoSessionScope(MAIN, [AGENT_WORKTREE], {});

describe('sessionInRepoScope', () => {
  it('keeps sessions running in the repository itself', () => {
    expect(sessionInRepoScope(MAIN, scope)).toBe(true);
  });

  it('keeps sessions running in a linked worktree', () => {
    expect(sessionInRepoScope(AGENT_WORKTREE, scope)).toBe(true);
  });

  it('drops sessions from another repository', () => {
    expect(sessionInRepoScope('C:\\dev\\booker-blitz', scope)).toBe(false);
  });

  it('uses the worktree map when the worktree list has not loaded', () => {
    const lazyScope = repoSessionScope(MAIN, [], { [DIALOG_WORKTREE]: MAIN });
    expect(sessionInRepoScope(DIALOG_WORKTREE, lazyScope)).toBe(true);
    expect(sessionInRepoScope('C:\\dev\\other\\unrelated', lazyScope)).toBe(false);
  });

  it('matches paths regardless of case, separators and trailing slashes', () => {
    expect(sessionInRepoScope('c:/dev/GITMOIRE/', scope)).toBe(true);
    expect(sessionInRepoScope('C:\\dev\\gitmoire-agent-planner-1a2b\\', scope)).toBe(true);
  });

  it('rejects empty paths', () => {
    expect(sessionInRepoScope('', scope)).toBe(false);
    expect(sessionInRepoScope(MAIN, repoSessionScope(''))).toBe(false);
  });
});

describe('worktreeForSession', () => {
  it('is null for the main repository', () => {
    expect(worktreeForSession(MAIN, scope)).toBeNull();
  });

  it('returns the worktree a session runs in', () => {
    expect(worktreeForSession(AGENT_WORKTREE, scope)).toBe(AGENT_WORKTREE);
  });

  it('returns the mapped path when only the worktree map knows it', () => {
    const lazyScope = repoSessionScope(MAIN, [], { [DIALOG_WORKTREE]: MAIN });
    expect(worktreeForSession(DIALOG_WORKTREE, lazyScope)).toBe(DIALOG_WORKTREE);
  });

  it('is null for sessions outside the repository', () => {
    expect(worktreeForSession('C:\\dev\\booker-blitz', scope)).toBeNull();
  });
});

describe('sessionsInRepoScope', () => {
  it('filters while preserving tab order', () => {
    const tabs = [
      { id: 'a', repoPath: MAIN },
      { id: 'b', repoPath: 'C:\\dev\\booker-blitz' },
      { id: 'c', repoPath: AGENT_WORKTREE },
    ];
    expect(sessionsInRepoScope(tabs, scope).map((tab) => tab.id)).toEqual(['a', 'c']);
  });

  it('returns nothing when no repository is selected', () => {
    expect(sessionsInRepoScope([{ repoPath: MAIN }], repoSessionScope(''))).toEqual([]);
  });
});
