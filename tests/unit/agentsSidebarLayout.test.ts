import { describe, expect, it } from 'vitest';
import {
  dividerBetween,
  gitSectionWeight,
  gitSubSectionMeta,
  isSectionOpen,
  moveSectionInOrder,
  moveSectionSides,
  moveSectionToEnd,
  oppositeSide,
  orderedSectionIds,
  resizeAdjacent,
  sanitizeGitSectionHeights,
  sanitizeHiddenSections,
  sanitizeSectionHeights,
  sanitizeSectionOrder,
  sanitizeSectionSides,
  sectionMeta,
  sectionSide,
  sectionWeight,
  sectionsForSide,
  visibleSections,
} from '@/features/agents/sidebarLayout';

describe('resizeAdjacent', () => {
  it('moves the divider and preserves the pair total', () => {
    expect(resizeAdjacent([200, 200, 100], 0, 50, [80, 80, 80])).toEqual([250, 150, 100]);
    expect(resizeAdjacent([200, 200, 100], 1, -30, [80, 80, 80])).toEqual([200, 170, 130]);
  });

  it('clamps to the minimum of either neighbour', () => {
    expect(resizeAdjacent([200, 200], 0, 500, [80, 90])).toEqual([310, 90]);
    expect(resizeAdjacent([200, 200], 0, -500, [80, 90])).toEqual([80, 320]);
  });

  it('ignores out-of-range dividers and impossible pairs', () => {
    expect(resizeAdjacent([200, 200], 1, 10, [80, 80])).toEqual([200, 200]);
    expect(resizeAdjacent([200, 200], -1, 10, [80, 80])).toEqual([200, 200]);
    expect(resizeAdjacent([100, 100], 0, 10, [150, 150])).toEqual([100, 100]);
  });

  it('does not mutate its input', () => {
    const sizes = [200, 200];
    resizeAdjacent(sizes, 0, 40, [80, 80]);
    expect(sizes).toEqual([200, 200]);
  });
});

describe('section helpers', () => {
  it('keeps the persisted graph id but titles it Git', () => {
    expect(sectionMeta('graph').title).toBe('Git');
  });

  it('filters hidden sections and keeps order', () => {
    const ids = visibleSections(['installed', 'previous']).map((s) => s.id);
    expect(ids).toEqual(['repositories', 'sessions', 'graph']);
  });

  it('returns nothing when every section is hidden', () => {
    expect(visibleSections(['repositories', 'installed', 'sessions', 'previous', 'graph'])).toEqual([]);
  });

  it('falls back to defaults and respects minimums', () => {
    const meta = sectionMeta('installed');
    expect(sectionWeight(meta, {})).toBe(meta.defaultHeight);
    expect(sectionWeight(meta, { installed: 10 })).toBe(meta.minHeight);
    expect(sectionWeight(meta, { installed: 300 })).toBe(300);
    expect(sectionWeight(meta, { installed: Number.NaN })).toBe(meta.defaultHeight);
  });

  it('shows dividers only between two expanded sections', () => {
    expect(dividerBetween(true, true)).toBe(true);
    expect(dividerBetween(true, false)).toBe(false);
    expect(dividerBetween(false, true)).toBe(false);
  });

  it('treats sections as open unless explicitly collapsed', () => {
    expect(isSectionOpen({}, 'graph')).toBe(true);
    expect(isSectionOpen({ graph: false }, 'graph')).toBe(false);
  });
});

describe('section ordering', () => {
  it('falls back to canonical order and appends missing sections', () => {
    expect(orderedSectionIds(undefined)).toEqual(['repositories', 'installed', 'sessions', 'previous', 'graph']);
    expect(orderedSectionIds(['graph', 'graph', 'bogus' as never, 'sessions'])).toEqual([
      'graph',
      'sessions',
      'repositories',
      'installed',
      'previous',
    ]);
  });

  it('moves a section before or after a target', () => {
    expect(moveSectionInOrder([], 'graph', 'repositories', 'before')).toEqual([
      'graph',
      'repositories',
      'installed',
      'sessions',
      'previous',
    ]);
    expect(moveSectionInOrder(['graph', 'sessions'], 'repositories', 'sessions', 'after')).toEqual([
      'graph',
      'sessions',
      'repositories',
      'installed',
      'previous',
    ]);
    expect(moveSectionInOrder([], 'graph', 'graph', 'after')).toEqual([
      'repositories',
      'installed',
      'sessions',
      'previous',
      'graph',
    ]);
  });

  it('moves a section to the end for empty-area drops', () => {
    expect(moveSectionToEnd([], 'installed')).toEqual(['repositories', 'sessions', 'previous', 'graph', 'installed']);
  });

  it('applies the order within each side', () => {
    const order = moveSectionInOrder([], 'graph', 'repositories', 'before');
    const sides = { graph: 'right' as const, sessions: 'right' as const };
    expect(sectionsForSide('right', [], sides, order).map((s) => s.id)).toEqual(['graph', 'sessions']);
    expect(sectionsForSide('left', [], sides, order).map((s) => s.id)).toEqual(['repositories', 'installed', 'previous']);
  });

  it('sanitises a persisted order', () => {
    expect(sanitizeSectionOrder(['graph', 'graph', 'nope', 3, 'sessions'])).toEqual(['graph', 'sessions']);
    expect(sanitizeSectionOrder('graph')).toEqual([]);
  });
});

describe('persisted state sanitising', () => {
  it('drops unknown ids and invalid heights', () => {
    expect(sanitizeSectionHeights({ graph: 200, bogus: 5, installed: -4, sessions: 'x' })).toEqual({ graph: 200 });
    expect(sanitizeSectionHeights(null)).toEqual({});
  });

  it('dedupes and filters hidden ids', () => {
    expect(sanitizeHiddenSections(['graph', 'graph', 'nope', 3])).toEqual(['graph']);
    expect(sanitizeHiddenSections('graph')).toEqual([]);
  });
});

describe('sidebar sides and git subsections', () => {
  it('defaults every section to the left and flips sides', () => {
    expect(sectionSide({}, 'graph')).toBe('left');
    expect(oppositeSide('left')).toBe('right');
    expect(oppositeSide('right')).toBe('left');
    expect(moveSectionSides({}, 'graph', 'right')).toEqual({ graph: 'right' });
  });

  it('partitions visible sections by side in canonical order', () => {
    const sides = { graph: 'right' as const, sessions: 'right' as const };
    expect(sectionsForSide('left', [], sides).map((s) => s.id)).toEqual(['repositories', 'installed', 'previous']);
    expect(sectionsForSide('right', [], sides).map((s) => s.id)).toEqual(['sessions', 'graph']);
    expect(sectionsForSide('right', ['graph'], sides).map((s) => s.id)).toEqual(['sessions']);
  });

  it('sanitises sides and git heights', () => {
    expect(sanitizeSectionSides({ graph: 'right', bogus: 'right', installed: 'middle', sessions: 1 })).toEqual({
      graph: 'right',
    });
    expect(sanitizeSectionSides(null)).toEqual({});
    expect(sanitizeGitSectionHeights({ history: 200, nope: 5, worktrees: -1 })).toEqual({ history: 200 });
  });

  it('falls back to defaults and respects git minimums', () => {
    const meta = gitSubSectionMeta('workingChanges');
    expect(gitSectionWeight(meta, {})).toBe(meta.defaultHeight);
    expect(gitSectionWeight(meta, { workingChanges: 10 })).toBe(meta.minHeight);
    expect(gitSectionWeight(meta, { workingChanges: 300 })).toBe(300);
  });
});
