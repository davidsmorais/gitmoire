export type AgentsInventorySection =
  | 'repositories'
  | 'installed'
  | 'sessions'
  | 'previous'
  | 'graph'
  | 'workingChanges';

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
  { id: 'graph', title: 'Git', minHeight: 96, defaultHeight: 210 },
  { id: 'workingChanges', title: 'Working changes', minHeight: 200, defaultHeight: 340 },
];

export const SIDEBAR_SECTION_IDS: readonly AgentsInventorySection[] = SIDEBAR_SECTIONS.map((s) => s.id);

export type SectionHeights = Partial<Record<AgentsInventorySection, number>>;

export function sectionMeta(id: AgentsInventorySection): SidebarSectionMeta {
  const meta = SIDEBAR_SECTIONS.find((s) => s.id === id);
  if (!meta) throw new Error(`Unknown sidebar section: ${id}`);
  return meta;
}

export function visibleSections(hidden: readonly AgentsInventorySection[]): SidebarSectionMeta[] {
  const hiddenSet = new Set(hidden);
  return SIDEBAR_SECTIONS.filter((s) => !hiddenSet.has(s.id));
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

export function sanitizeHiddenSections(value: unknown): AgentsInventorySection[] {
  if (!Array.isArray(value)) return [];
  const known = new Set<string>(SIDEBAR_SECTION_IDS);
  return Array.from(new Set(value.filter((v): v is AgentsInventorySection => typeof v === 'string' && known.has(v))));
}
