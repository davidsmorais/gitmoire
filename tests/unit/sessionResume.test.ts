import { describe, expect, it } from 'vitest';
import type { CliSessionInfo } from '@darkmagicstudios/core';
import type { AgentRecent } from '@/features/agents/store';
import {
  agentIdForRecent,
  groupRecents,
  matchRecentsToSessions,
  normalizeSessionTitle,
  sessionForRecent,
  sessionGroupKey,
} from '@/features/agents/sessionResume';

const REPO = 'C:\\dev\\gitmoire';

function recent(overrides: Partial<AgentRecent> = {}): AgentRecent {
  return {
    name: 'Claude Code',
    program: 'C:\\bin\\claude.exe',
    args: [],
    commandId: 'detected:claude',
    repoPath: REPO,
    closedAt: 1_000_000,
    ...overrides,
  };
}

function session(overrides: Partial<CliSessionInfo> = {}): CliSessionInfo {
  return {
    id: 'session-1',
    title: '',
    updatedAt: 1_000_000,
    createdAt: null,
    cwd: REPO,
    resumeArgs: ['--resume', 'session-1'],
    ...overrides,
  };
}

describe('agentIdForRecent', () => {
  it('prefers the detected command id', () => {
    expect(agentIdForRecent({ program: 'C:\\bin\\codex.exe', commandId: 'detected:claude' })).toBe(
      'claude',
    );
  });

  it('falls back to the program name for older recents', () => {
    expect(agentIdForRecent({ program: '/usr/local/bin/cursor-agent' })).toBe('cursor');
    expect(agentIdForRecent({ program: 'C:\\bin\\agy.exe' })).toBe('antigravity');
    expect(agentIdForRecent({ program: 'claude' })).toBe('claude');
  });

  it('ignores custom commands', () => {
    expect(agentIdForRecent({ program: 'claude', commandId: 'custom:mine' })).toBeNull();
    expect(agentIdForRecent({ program: 'my-wrapper' })).toBeNull();
  });
});

describe('normalizeSessionTitle', () => {
  it('strips punctuation, emoji and case', () => {
    expect(normalizeSessionTitle('  ✳ Resume linked sessions! ')).toBe('resume linked sessions');
    expect(normalizeSessionTitle('Orchestrator: worktree grouping')).toBe(
      'orchestrator worktree grouping',
    );
  });
});

describe('matchRecentsToSessions', () => {
  it('links recents to sessions with the same title', () => {
    const first = recent({ name: 'Resume linked sessions', closedAt: 1_000_000 });
    const second = recent({ name: 'Fix the sidebar', closedAt: 2_000_000 });
    const groups = groupRecents([first, second]);
    const lists = new Map([
      [
        sessionGroupKey('claude', REPO),
        [
          session({ id: 'a', title: 'Resume linked sessions', updatedAt: 990_000 }),
          session({ id: 'b', title: 'Fix the sidebar', updatedAt: 1_990_000 }),
        ],
      ],
    ]);
    const matches = matchRecentsToSessions(groups, lists);
    expect(matches.get(1_000_000)?.id).toBe('a');
    expect(matches.get(2_000_000)?.id).toBe('b');
  });

  it('links by close time when titles are generic', () => {
    const older = recent({ name: 'Claude Code', closedAt: 1_000_000 });
    const newer = recent({ name: 'Claude Code', closedAt: 1_000_000 + 60_000 });
    const groups = groupRecents([older, newer]);
    const lists = new Map([
      [
        sessionGroupKey('claude', REPO),
        [
          session({ id: 'new', title: 'Something else', updatedAt: 1_050_000 }),
          session({ id: 'old', title: 'Another topic', updatedAt: 900_000 }),
        ],
      ],
    ]);
    const matches = matchRecentsToSessions(groups, lists);
    expect(matches.get(1_000_000)?.id).toBe('old');
    expect(matches.get(1_060_000)?.id).toBe('new');
  });

  it('never assigns the same session twice', () => {
    const first = recent({ name: 'Same title', closedAt: 1_000_000 });
    const second = recent({ name: 'Same title', closedAt: 2_000_000 });
    const groups = groupRecents([first, second]);
    const lists = new Map([
      [
        sessionGroupKey('claude', REPO),
        [session({ id: 'only', title: 'Same title', updatedAt: 1_100_000 })],
      ],
    ]);
    const matches = matchRecentsToSessions(groups, lists);
    expect(matches.size).toBe(1);
    expect(matches.get(1_000_000)?.id).toBe('only');
  });

  it('honours a session id stored on the recent', () => {
    const stored = recent({
      name: 'Renamed by hand',
      sessionId: 'b',
      closedAt: 1_000_000,
    });
    const groups = groupRecents([stored]);
    const lists = new Map([
      [
        sessionGroupKey('claude', REPO),
        [
          session({ id: 'a', title: 'Renamed by hand', updatedAt: 1_000_000 }),
          session({ id: 'b', title: 'Different title', updatedAt: 500_000 }),
        ],
      ],
    ]);
    const matches = matchRecentsToSessions(groups, lists);
    expect(matches.get(1_000_000)?.id).toBe('b');
  });

  it('leaves recents without a credible session unmatched', () => {
    const groups = groupRecents([recent({ name: 'Unrelated work', closedAt: 1_000_000 })]);
    const lists = new Map([
      [
        sessionGroupKey('claude', REPO),
        [session({ id: 'far', title: 'Something different', updatedAt: 1_000_000 - 48 * 3_600_000 })],
      ],
    ]);
    expect(matchRecentsToSessions(groups, lists).size).toBe(0);
  });

  it('ignores sessions that were still active after the recent closed', () => {
    const groups = groupRecents([recent({ name: 'Same title', closedAt: 1_000_000 })]);
    const lists = new Map([
      [
        sessionGroupKey('claude', REPO),
        [session({ id: 'running', title: 'Same title', updatedAt: 1_000_000 + 60 * 60_000 })],
      ],
    ]);
    expect(matchRecentsToSessions(groups, lists).size).toBe(0);
  });

  it('lets several recents share one explicitly stored session id', () => {
    const first = recent({ sessionId: 'shared', closedAt: 1_000_000 });
    const second = recent({ sessionId: 'shared', closedAt: 2_000_000 });
    const groups = groupRecents([first, second]);
    const lists = new Map([
      [sessionGroupKey('claude', REPO), [session({ id: 'shared', title: 'Anything' })]],
    ]);
    const matches = matchRecentsToSessions(groups, lists);
    expect(matches.get(1_000_000)?.id).toBe('shared');
    expect(matches.get(2_000_000)?.id).toBe('shared');
  });

  it('groups by agent and repository', () => {
    const groups = groupRecents([
      recent(),
      recent({ program: 'C:\\bin\\codex.exe', commandId: 'detected:codex' }),
      recent({ repoPath: 'C:\\dev\\other' }),
    ]);
    expect(groups).toHaveLength(3);
  });
});

describe('sessionForRecent', () => {
  it('uses the discovered session when linked', () => {
    const linked = session({ id: 'linked', resumeArgs: ['--resume', 'linked'] });
    expect(sessionForRecent(recent(), new Map([[1_000_000, linked]]))).toBe(linked);
  });

  it('reuses resume arguments stored on the recent', () => {
    const resumed = recent({ sessionId: 'stored', args: ['--resume', 'stored'] });
    const fallback = sessionForRecent(resumed, new Map());
    expect(fallback?.id).toBe('stored');
    expect(fallback?.resumeArgs).toEqual(['--resume', 'stored']);
  });

  it('returns null when nothing links the recent to a session', () => {
    expect(sessionForRecent(recent(), new Map())).toBeNull();
  });
});
