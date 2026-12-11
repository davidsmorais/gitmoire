export type AgentsInventorySection =
  | 'repositories'
  | 'installed'
  | 'sessions'
  | 'previous'
  | 'graph';

export interface SidebarSectionMeta {
  id: AgentsInventorySection;
  title: string;
  minHeight: number;
  defaultHeight: number;
}

export const SIDEBAR_SECTIONS: readonly SidebarSectionMeta[] = [
  { id: 'repositories', title: 'Repositories', minHeight: 96, defaultHeight: 260 },
  { id: 'installed', title: 'Installed', minHeight: 72, defaultHeight: 120 },
  { id: 'sessions', title: 'Agents', minHeight: 72, defaultHeight: 140 },
  { id: 'previous', title: 'Previous', minHeight: 72, defaultHeight: 120 },
  { id: 'graph', title: 'Git', minHeight: 200, defaultHeight: 460 },
];

export const SIDEBAR_SECTION_IDS: readonly AgentsInventorySection[] = SIDEBAR_SECTIONS.map((s) => s.id);

export type SectionHeights = Partial<Record<AgentsInventorySection, number>>;

export type SidebarSide = 'left' | 'right';

export type SectionSides = Partial<Record<AgentsInventorySection, SidebarSide>>;

export function sectionSide(sides: SectionSides, id: AgentsInventorySection): SidebarSide {
  return sides[id] === 'right' ? 'right' : 'left';
}

export function oppositeSide(side: SidebarSide): SidebarSide {
  return side === 'left' ? 'right' : 'left';
}

export type SectionPlacement = 'before' | 'after';

export function orderedSectionIds(
  order: readonly AgentsInventorySection[] | undefined,
): AgentsInventorySection[] {
  const known = new Set<AgentsInventorySection>(SIDEBAR_SECTION_IDS);
  const seen = new Set<AgentsInventorySection>();
  const out: AgentsInventorySection[] = [];
  for (const id of order ?? []) {
    if (known.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  for (const id of SIDEBAR_SECTION_IDS) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export function moveSectionInOrder(
  order: readonly AgentsInventorySection[] | undefined,
  id: AgentsInventorySection,
  targetId: AgentsInventorySection,
  placement: SectionPlacement,
): AgentsInventorySection[] {
  const ids = orderedSectionIds(order).filter((x) => x !== id);
  const targetIdx = ids.indexOf(targetId);
  if (targetIdx < 0) return orderedSectionIds(order);
  ids.splice(placement === 'before' ? targetIdx : targetIdx + 1, 0, id);
  return ids;
}

export function moveSectionToEnd(
  order: readonly AgentsInventorySection[] | undefined,
  id: AgentsInventorySection,
): AgentsInventorySection[] {
  return [...orderedSectionIds(order).filter((x) => x !== id), id];
}

export function sectionsForSide(
  side: SidebarSide,
  hidden: readonly AgentsInventorySection[],
  sides: SectionSides,
  order?: readonly AgentsInventorySection[],
): SidebarSectionMeta[] {
  const hiddenSet = new Set(hidden);
  const byId = new Map(SIDEBAR_SECTIONS.map((s) => [s.id, s]));
  return orderedSectionIds(order)
    .filter((id) => !hiddenSet.has(id) && sectionSide(sides, id) === side)
    .map((id) => byId.get(id) as SidebarSectionMeta);
}

export function moveSectionSides(
  sides: SectionSides,
  id: AgentsInventorySection,
  side: SidebarSide,
): SectionSides {
  return { ...sides, [id]: side };
}

export type GitSubSection = 'worktrees' | 'history' | 'workingChanges';

export interface GitSubSectionMeta {
  id: GitSubSection;
  title: string;
  minHeight: number;
  defaultHeight: number;
}

export const GIT_SUBSECTIONS: readonly GitSubSectionMeta[] = [
  { id: 'worktrees', title: 'Worktrees', minHeight: 56, defaultHeight: 120 },
  { id: 'history', title: 'History', minHeight: 72, defaultHeight: 180 },
  { id: 'workingChanges', title: 'Working changes', minHeight: 72, defaultHeight: 220 },
];

export const GIT_SUBSECTION_IDS: readonly GitSubSection[] = GIT_SUBSECTIONS.map((s) => s.id);

export type GitSectionHeights = Partial<Record<GitSubSection, number>>;

export function gitSubSectionMeta(id: GitSubSection): GitSubSectionMeta {
  const meta = GIT_SUBSECTIONS.find((s) => s.id === id);
  if (!meta) throw new Error(`Unknown git subsection: ${id}`);
  return meta;
}

export function gitSectionWeight(meta: GitSubSectionMeta, heights: GitSectionHeights): number {
  const stored = heights[meta.id];
  const value = typeof stored === 'number' && Number.isFinite(stored) ? stored : meta.defaultHeight;
  return Math.max(meta.minHeight, value);
}

export function sectionMeta(id: AgentsInventorySection): SidebarSectionMeta {
  const meta = SIDEBAR_SECTIONS.find((s) => s.id === id);
  if (!meta) throw new Error(`Unknown sidebar section: ${id}`);
  return meta;
}

export function visibleSections(
  hidden: readonly AgentsInventorySection[],
  order?: readonly AgentsInventorySection[],
): SidebarSectionMeta[] {
  const hiddenSet = new Set(hidden);
  const byId = new Map(SIDEBAR_SECTIONS.map((s) => [s.id, s]));
  return orderedSectionIds(order)
    .filter((id) => !hiddenSet.has(id))
    .map((id) => byId.get(id) as SidebarSectionMeta);
}

export function sectionWeight(meta: SidebarSectionMeta, heights: SectionHeights): number {
  const stored = heights[meta.id];
  const value = typeof stored === 'number' && Number.isFinite(stored) ? stored : meta.defaultHeight;
  return Math.max(meta.minHeight, value);
}

export function resizeAdjacent(
  sizes: readonly number[],
  index: number,
  delta: number,
  mins: readonly number[],
): number[] {
  const next = [...sizes];
  if (index < 0 || index + 1 >= sizes.length) return next;
  const total = sizes[index] + sizes[index + 1];
  const minA = mins[index] ?? 0;
  const minB = mins[index + 1] ?? 0;
  if (total < minA + minB) return next;
  const a = Math.min(total - minB, Math.max(minA, sizes[index] + delta));
  next[index] = a;
  next[index + 1] = total - a;
  return next;
}

export function dividerBetween(aOpen: boolean, bOpen: boolean): boolean {
  return aOpen && bOpen;
}

export function isSectionOpen(sections: Partial<Record<string, boolean>>, id: string): boolean {
  return sections[id] !== false;
}

export function sanitizeSectionHeights(value: unknown): SectionHeights {
  if (!value || typeof value !== 'object') return {};
  const out: SectionHeights = {};
  for (const id of SIDEBAR_SECTION_IDS) {
    const v = (value as Record<string, unknown>)[id];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[id] = v;
  }
  return out;
}

export function sanitizeSectionSides(value: unknown): SectionSides {
  if (!value || typeof value !== 'object') return {};
  const out: SectionSides = {};
  for (const id of SIDEBAR_SECTION_IDS) {
    const v = (value as Record<string, unknown>)[id];
    if (v === 'left' || v === 'right') out[id] = v;
  }
  return out;
}

export function sanitizeGitSectionHeights(value: unknown): GitSectionHeights {
  if (!value || typeof value !== 'object') return {};
  const out: GitSectionHeights = {};
  for (const id of GIT_SUBSECTION_IDS) {
    const v = (value as Record<string, unknown>)[id];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[id] = v;
  }
  return out;
}

export function sanitizeSectionOrder(value: unknown): AgentsInventorySection[] {
  if (!Array.isArray(value)) return [];
  const known = new Set<string>(SIDEBAR_SECTION_IDS);
  const seen = new Set<string>();
  const out: AgentsInventorySection[] = [];
  for (const v of value) {
    if (typeof v === 'string' && known.has(v) && !seen.has(v)) {
      seen.add(v);
      out.push(v as AgentsInventorySection);
    }
  }
  return out;
}

export function sanitizeHiddenSections(value: unknown): AgentsInventorySection[] {
  if (!Array.isArray(value)) return [];
  const known = new Set<string>(SIDEBAR_SECTION_IDS);
  return Array.from(new Set(value.filter((v): v is AgentsInventorySection => typeof v === 'string' && known.has(v))));
}
