import type { CSSProperties } from 'react';
import { normalizeRepoPath, useProjects } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { useRepo } from '@/features/repository/store';
import { requestCloseRepo } from '@/features/repository/repoActions';

export const REPO_GROUP_COLOR_IDS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
export type RepoGroupColorId = (typeof REPO_GROUP_COLOR_IDS)[number];

export const UNGROUPED_TAB_GROUP = '__ungrouped__';
export const REPOSITORY_GROUP_MAX = 24;

export interface RepositoryGroupDef {
  id: string;
  name: string;
  colorId: RepoGroupColorId;
}

export function groupColorStyle(colorId: RepoGroupColorId): CSSProperties {
  return { backgroundColor: `hsl(var(--graph-${colorId}))` };
}

export function sanitizeRepositoryGroups(value: unknown): RepositoryGroupDef[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: RepositoryGroupDef[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const name = typeof rec.name === 'string' ? rec.name.trim() : '';
    const rawColor = typeof rec.colorId === 'string' ? rec.colorId.trim() : '0';
    const colorId = (REPO_GROUP_COLOR_IDS as readonly string[]).includes(rawColor)
      ? (rawColor as RepoGroupColorId)
      : '0';
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name, colorId });
    if (result.length >= REPOSITORY_GROUP_MAX) break;
  }
  return result;
}

export function sanitizeRepoGroupAssignments(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [path, groupId] of Object.entries(value as Record<string, unknown>)) {
    if (typeof path !== 'string' || !path.trim()) continue;
    if (typeof groupId !== 'string' || !groupId.trim()) continue;
    result[path] = groupId.trim();
  }
  return result;
}

export function sanitizeRepoJumpShortcuts(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object') return {};
  const result: Record<string, number> = {};
  for (const [path, slot] of Object.entries(value as Record<string, unknown>)) {
    if (typeof path !== 'string' || !path.trim()) continue;
    const n = typeof slot === 'number' ? slot : Number(slot);
    if (!Number.isInteger(n) || n < 1 || n > 9) continue;
    result[path.trim()] = n;
  }
  return result;
}

export function assignmentKeyForPath(path: string, worktreeMainPaths: Record<string, string>): string {
  return worktreeMainPaths[path] ?? path;
}

const normalizedAssignmentIndex = new WeakMap<Record<string, string>, Map<string, string>>();

function assignmentIndex(assignments: Record<string, string>): Map<string, string> {
  const cached = normalizedAssignmentIndex.get(assignments);
  if (cached) return cached;
  const index = new Map<string, string>();
  for (const [assignedPath, groupId] of Object.entries(assignments)) {
    const key = normalizeRepoPath(assignedPath);
    if (!index.has(key)) index.set(key, groupId);
  }
  normalizedAssignmentIndex.set(assignments, index);
  return index;
}

export function groupIdForPath(
  path: string,
  assignments: Record<string, string>,
  worktreeMainPaths: Record<string, string>,
): string | null {
  const key = assignmentKeyForPath(path, worktreeMainPaths);
  const direct = assignments[key] ?? assignments[path];
  if (direct) return direct;
  return assignmentIndex(assignments).get(normalizeRepoPath(key)) ?? null;
}

export function reposMatchingGroup(
  groupId: string,
  paths: readonly string[],
  assignments: Record<string, string>,
  worktreeMainPaths: Record<string, string>,
): string[] {
  return paths.filter((path) => {
    const id = groupIdForPath(path, assignments, worktreeMainPaths);
    if (groupId === UNGROUPED_TAB_GROUP) return !id;
    return id === groupId;
  });
}

export interface TabGroupSegment {
  groupId: string;
  label: string;
  colorId: RepoGroupColorId | null;
  paths: string[];
}

export function buildTabGroupSegments(
  tabs: readonly string[],
  groups: readonly RepositoryGroupDef[],
  assignments: Record<string, string>,
  worktreeMainPaths: Record<string, string>,
): TabGroupSegment[] {
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const buckets = new Map<string, string[]>();
  const order: string[] = [];

  for (const path of tabs) {
    const gid = groupIdForPath(path, assignments, worktreeMainPaths) ?? UNGROUPED_TAB_GROUP;
    if (!buckets.has(gid)) {
      buckets.set(gid, []);
      order.push(gid);
    }
    buckets.get(gid)!.push(path);
  }

  return order.map((groupId) => {
    if (groupId === UNGROUPED_TAB_GROUP) {
      return {
        groupId,
        label: 'Other',
        colorId: null,
        paths: buckets.get(groupId) ?? [],
      };
    }
    const def = groupById.get(groupId);
    return {
      groupId,
      label: def?.name ?? 'Group',
      colorId: def?.colorId ?? '0',
      paths: buckets.get(groupId) ?? [],
    };
  });
}

export function jumpSlotForPath(
  path: string,
  shortcuts: Record<string, number>,
  worktreeMainPaths: Record<string, string>,
): number | null {
  const key = assignmentKeyForPath(path, worktreeMainPaths);
  return shortcuts[key] ?? shortcuts[path] ?? null;
}

export function pathForJumpSlot(
  slot: number,
  openTabs: readonly string[],
  shortcuts: Record<string, number>,
  worktreeMainPaths: Record<string, string>,
): string | null {
  for (const path of openTabs) {
    if (jumpSlotForPath(path, shortcuts, worktreeMainPaths) === slot) return path;
  }
  return null;
}

export async function openAllReposInGroup(groupId: string): Promise<void> {
  const settings = useSettings.getState();
  const ui = useUi.getState();
  const worktreeMainPaths = ui.worktreeMainPaths;
  const candidates = new Set<string>([
    ...ui.repoTabs,
    ...useRepo.getState().recents.map((r) => r.path),
    ...useProjects.getState().discoveries.map((d) => d.path),
  ]);
  const paths = reposMatchingGroup(
    groupId,
    Array.from(candidates),
    settings.repoGroupAssignments,
    worktreeMainPaths,
  );
  for (const path of paths) {
    if (ui.repoTabs.includes(path)) continue;
    try {
      await useRepo.getState().open(path);
    } catch {
      continue;
    }
  }
}

export async function closeAllReposInGroup(groupId: string): Promise<void> {
  const settings = useSettings.getState();
  const ui = useUi.getState();
  const paths = reposMatchingGroup(
    groupId,
    ui.repoTabs,
    settings.repoGroupAssignments,
    ui.worktreeMainPaths,
  );
  for (const path of paths) await requestCloseRepo(path);
}

export function modJumpLabel(slot: number): string {
  return `mod+${slot}`;
}

export function assignRepoToGroup(path: string, groupId: string | null): void {
  const ui = useUi.getState();
  const key = assignmentKeyForPath(path, ui.worktreeMainPaths);
  useSettings.getState().setRepoGroupAssignment(key, groupId);
  const settings = useSettings.getState();
  const segments = buildTabGroupSegments(
    ui.repoTabs,
    settings.repositoryGroups,
    settings.repoGroupAssignments,
    ui.worktreeMainPaths,
  );
  const targetId = groupId ?? UNGROUPED_TAB_GROUP;
  const segment = segments.find((seg) => seg.groupId === targetId);
  const anchor = segment?.paths[segment.paths.length - 1];
  if (anchor && anchor !== path && ui.repoTabs.includes(path)) ui.moveRepoTab(path, anchor);
}

export function assignRepoJumpShortcut(path: string, slot: number | null): void {
  const key = assignmentKeyForPath(path, useUi.getState().worktreeMainPaths);
  useSettings.getState().setRepoJumpShortcut(key, slot);
}
