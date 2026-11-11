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
  /** Minimum height in px while expanded (header excluded from the weight, included in the min). */
  minHeight: number;
  /** Initial weight in px when the user has not resized yet. */
  defaultHeight: number;
}

/** Display order is the array order. The `graph` id is kept for persisted-state compatibility; it renders as "Git". */
export const SIDEBAR_SECTIONS: readonly SidebarSectionMeta[] = [
  { id: 'repositories', title: 'Repositories', minHeight: 96, defaultHeight: 260 },
  { id: 'installed', title: 'Installed', minHeight: 72, defaultHeight: 120 },
  { id: 'sessions', title: 'Agents', minHeight: 72, defaultHeight: 140 },
  { id: 'previous', title: 'Previous', minHeight: 72, defaultHeight: 120 },
  { id: 'graph', title: 'Git', minHeight: 96, defaultHeight: 220 },
  { id: 'workingChanges', title: 'Working changes', minHeight: 72, defaultHeight: 160 },
];

export const SIDEBAR_SECTION_IDS: readonly AgentsInventorySection[] = SIDEBAR_SECTIONS.map((s) => s.id);

export type SectionHeights = Partial<Record<AgentsInventorySection, number>>;

export function sectionMeta(id: AgentsInventorySection): SidebarSectionMeta {
  const meta = SIDEBAR_SECTIONS.find((s) => s.id === id);
  if (!meta) throw new Error(`Unknown sidebar section: ${id}`);
  return meta;
}

/** Sections that render, in display order, minus the user-hidden ones. */
export function visibleSections(hidden: readonly AgentsInventorySection[]): SidebarSectionMeta[] {
  const hiddenSet = new Set(hidden);
  return SIDEBAR_SECTIONS.filter((s) => !hiddenSet.has(s.id));
}

/** Persisted weight for a section, falling back to its default and never below its minimum. */
export function sectionWeight(meta: SidebarSectionMeta, heights: SectionHeights): number {
  const stored = heights[meta.id];
  const value = typeof stored === 'number' && Number.isFinite(stored) ? stored : meta.defaultHeight;
  return Math.max(meta.minHeight, value);
}

/**
 * Move a divider by `delta` px (positive = down). `sizes[index]` grows by delta and
 * `sizes[index + 1]` shrinks by delta; both are clamped to their minimums and the pair's
 * total is preserved, so the layout can never grow past the sidebar.
 */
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

/** True when a divider belongs between two neighbouring sections (both must be expanded). */
export function dividerBetween(aOpen: boolean, bOpen: boolean): boolean {
  return aOpen && bOpen;
}

/** Whether `id` is expanded. Sections default to open; only an explicit `false` collapses them. */
export function isSectionOpen(sections: Partial<Record<string, boolean>>, id: string): boolean {
  return sections[id] !== false;
}

/** Normalise untrusted persisted heights: keep known ids with finite positive numbers. */
export function sanitizeSectionHeights(value: unknown): SectionHeights {
  if (!value || typeof value !== 'object') return {};
  const out: SectionHeights = {};
  for (const id of SIDEBAR_SECTION_IDS) {
    const v = (value as Record<string, unknown>)[id];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[id] = v;
  }
  return out;
}

/** Normalise untrusted persisted hidden-section ids. */
export function sanitizeHiddenSections(value: unknown): AgentsInventorySection[] {
  if (!Array.isArray(value)) return [];
  const known = new Set<string>(SIDEBAR_SECTION_IDS);
  return Array.from(new Set(value.filter((v): v is AgentsInventorySection => typeof v === 'string' && known.has(v))));
}
