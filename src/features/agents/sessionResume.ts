import type { CliAgentId, CliSessionInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { pathKey } from './repoScope';
import type { AgentRecent } from './store';

const HOUR_MS = 3_600_000;
const FUTURE_SLACK_MS = 10 * 60_000;
const SESSION_CACHE_MS = 20_000;
const MIN_TITLE_LENGTH = 8;
const TIME_ONLY_FLOOR = 16;

const PROGRAM_AGENTS: Record<string, CliAgentId> = {
  claude: 'claude',
  codex: 'codex',
  opencode: 'opencode',
  agy: 'antigravity',
  'cursor-agent': 'cursor',
  agent: 'cursor',
  vibe: 'vibe',
};

export interface RecentSessionGroup {
  agentId: CliAgentId;
  program: string;
  repoPath: string;
  recents: AgentRecent[];
}

interface CacheEntry {
  at: number;
  sessions: CliSessionInfo[];
}

const cache = new Map<string, CacheEntry>();
const flights = new Map<string, Promise<CliSessionInfo[]>>();

function programStem(program: string): string {
  const base = program.split(/[\\/]/).filter(Boolean).pop() ?? program;
  return base.replace(/\.(exe|cmd|bat|ps1)$/i, '').toLowerCase();
}

function knownAgent(value: string | undefined): CliAgentId | null {
  if (!value) return null;
  return Object.hasOwn(PROGRAM_AGENTS, value) ? PROGRAM_AGENTS[value] : null;
}

export function agentIdForRecent(
  recent: Pick<AgentRecent, 'program' | 'commandId'>,
): CliAgentId | null {
  const commandId = recent.commandId ?? '';
  if (commandId.startsWith('detected:')) return knownAgent(commandId.slice('detected:'.length));
  if (commandId.startsWith('custom:')) return null;
  return knownAgent(programStem(recent.program));
}

export function normalizeSessionTitle(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function sessionGroupKey(agentId: string, repoPath: string): string {
  return `${agentId}\u0000${pathKey(repoPath)}`;
}

function titleTokens(value: string): Set<string> {
  return new Set(value.split(' ').filter((token) => token.length >= 4));
}

export function scoreSessionMatch(
  recent: Pick<AgentRecent, 'name' | 'customName' | 'closedAt'>,
  session: Pick<CliSessionInfo, 'title' | 'updatedAt'>,
): number | null {
  const recentTitle = normalizeSessionTitle(recent.customName || recent.name);
  const sessionTitle = normalizeSessionTitle(session.title);
  let titleScore = 0;
  if (recentTitle && sessionTitle) {
    if (recentTitle === sessionTitle) {
      titleScore = 100;
    } else if (
      recentTitle.length >= MIN_TITLE_LENGTH &&
      sessionTitle.length >= MIN_TITLE_LENGTH &&
      (recentTitle.includes(sessionTitle) || sessionTitle.includes(recentTitle))
    ) {
      titleScore = 70;
    } else {
      const recentTokens = titleTokens(recentTitle);
      const sessionTokens = titleTokens(sessionTitle);
      let common = 0;
      for (const token of recentTokens) if (sessionTokens.has(token)) common += 1;
      if (common >= 3) titleScore = 30 + Math.min(common, 6) * 8;
    }
  }
  const updatedAt = session.updatedAt;
  if (updatedAt !== null && updatedAt - recent.closedAt > FUTURE_SLACK_MS) return null;
  const distance =
    updatedAt === null
      ? Number.POSITIVE_INFINITY
      : updatedAt >= recent.closedAt
        ? (updatedAt - recent.closedAt) * 4
        : recent.closedAt - updatedAt;
  const hours = distance / HOUR_MS;
  const timeScore = Number.isFinite(hours) ? Math.max(0, 40 - hours * 6) : 0;
  if (titleScore < 50 && timeScore < TIME_ONLY_FLOOR) return null;
  return titleScore * 2 + timeScore;
}

export function groupRecents(recents: AgentRecent[]): RecentSessionGroup[] {
  const groups = new Map<string, RecentSessionGroup>();
  for (const recent of recents) {
    const agentId = agentIdForRecent(recent);
    if (!agentId) continue;
    const key = sessionGroupKey(agentId, recent.repoPath);
    const existing = groups.get(key);
    if (existing) {
      existing.recents.push(recent);
    } else {
      groups.set(key, {
        agentId,
        program: recent.program,
        repoPath: recent.repoPath,
        recents: [recent],
      });
    }
  }
  return [...groups.values()];
}

export function matchRecentsToSessions(
  groups: RecentSessionGroup[],
  lists: Map<string, CliSessionInfo[]>,
): Map<number, CliSessionInfo> {
  const matches = new Map<number, CliSessionInfo>();
  for (const group of groups) {
    const sessions = lists.get(sessionGroupKey(group.agentId, group.repoPath)) ?? [];
    if (sessions.length === 0) continue;
    const used = new Set<number>();
    const pending: AgentRecent[] = [];
    for (const recent of group.recents) {
      const stored = recent.sessionId;
      if (!stored) {
        pending.push(recent);
        continue;
      }
      const index = sessions.findIndex((session) => session.id === stored);
      if (index < 0) {
        pending.push(recent);
        continue;
      }
      used.add(index);
      matches.set(recent.closedAt, sessions[index]);
    }
    const pairs: { recent: AgentRecent; index: number; score: number }[] = [];
    for (const recent of pending) {
      for (let index = 0; index < sessions.length; index += 1) {
        if (used.has(index)) continue;
        const score = scoreSessionMatch(recent, sessions[index]);
        if (score !== null) pairs.push({ recent, index, score });
      }
    }
    pairs.sort(
      (a, b) => b.score - a.score || b.recent.closedAt - a.recent.closedAt,
    );
    const claimed = new Set<number>();
    for (const pair of pairs) {
      if (claimed.has(pair.recent.closedAt) || used.has(pair.index)) continue;
      claimed.add(pair.recent.closedAt);
      used.add(pair.index);
      matches.set(pair.recent.closedAt, sessions[pair.index]);
    }
  }
  return matches;
}

function cacheKey(agentId: string, program: string, repoPath: string): string {
  return `${sessionGroupKey(agentId, repoPath)}\u0000${program}`;
}

export function loadSessions(
  agentId: string,
  program: string,
  repoPath: string,
  force = false,
): Promise<CliSessionInfo[]> {
  const key = cacheKey(agentId, program, repoPath);
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < SESSION_CACHE_MS) {
    return Promise.resolve(hit.sessions);
  }
  const flight = flights.get(key);
  if (flight) return flight;
  const next = ipc
    .aiCliSessions(agentId, program, repoPath)
    .then((sessions) => {
      cache.set(key, { at: Date.now(), sessions });
      return sessions;
    })
    .catch(() => [] as CliSessionInfo[])
    .finally(() => {
      flights.delete(key);
    });
  flights.set(key, next);
  return next;
}

function cachedAt(agentId: string, program: string, repoPath: string): number {
  return cache.get(cacheKey(agentId, program, repoPath))?.at ?? 0;
}

export async function linkRecents(recents: AgentRecent[]): Promise<Map<number, CliSessionInfo>> {
  const groups = groupRecents(recents);
  if (groups.length === 0) return new Map();
  const lists = new Map<string, CliSessionInfo[]>();
  await Promise.all(
    groups.map(async (group) => {
      const newestClose = Math.max(...group.recents.map((recent) => recent.closedAt));
      const stale = newestClose > cachedAt(group.agentId, group.program, group.repoPath);
      const sessions = await loadSessions(group.agentId, group.program, group.repoPath, stale);
      lists.set(sessionGroupKey(group.agentId, group.repoPath), sessions);
    }),
  );
  return matchRecentsToSessions(groups, lists);
}

export function sessionForRecent(
  recent: AgentRecent,
  matches: Map<number, CliSessionInfo>,
): CliSessionInfo | null {
  const linked = matches.get(recent.closedAt);
  if (linked) return linked;
  if (!recent.sessionId || recent.args.length === 0) return null;
  return {
    id: recent.sessionId,
    title: recent.customName || recent.name,
    updatedAt: recent.closedAt,
    createdAt: null,
    cwd: recent.repoPath,
    resumeArgs: recent.args,
  };
}
