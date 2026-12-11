import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SIDEBAR_ELEMENTS,
  SIDEBAR_ELEMENT_LABELS,
  moveIdInOrder,
  orderedIds,
  useUi,
} from '@/features/ui/store';
import { SIDEBAR_SECTIONS } from '@/features/sidebar/Sidebar';

describe('sidebar elements visibility', () => {
  beforeEach(() => {
    useUi.getState().resetSidebarElements();
  });

  it('defaults all sidebar elements to true', () => {
    const elements = useUi.getState().sidebarElements;
    expect(elements).toEqual(DEFAULT_SIDEBAR_ELEMENTS);
    expect(elements.branches).toBe(true);
    expect(elements.agents).toBe(true);
    expect(elements.worktrees).toBe(true);
    expect(elements.pullRequests).toBe(true);
    expect(elements.issues).toBe(true);
    expect(elements.remotes).toBe(true);
    expect(elements.tags).toBe(true);
    expect(elements.stashes).toBe(true);
    expect(elements.submodules).toBe(true);
    expect(elements.filter).toBe(true);
  });

  it('has readable labels for every sidebar section and filter', () => {
    for (const section of SIDEBAR_SECTIONS) {
      expect(SIDEBAR_ELEMENT_LABELS[section]).toBeDefined();
      expect(SIDEBAR_ELEMENT_LABELS[section].length).toBeGreaterThan(0);
    }
    expect(SIDEBAR_ELEMENT_LABELS.filter).toBe('Filter refs bar');
  });

  it('sets visibility for individual sidebar elements', () => {
    useUi.getState().setSidebarElement('agents', false);
    expect(useUi.getState().sidebarElements.agents).toBe(false);
    expect(useUi.getState().sidebarElements.branches).toBe(true);

    useUi.getState().setSidebarElement('agents', true);
    expect(useUi.getState().sidebarElements.agents).toBe(true);
  });

  it('toggles visibility for individual sidebar elements', () => {
    expect(useUi.getState().sidebarElements.worktrees).toBe(true);
    useUi.getState().toggleSidebarElement('worktrees');
    expect(useUi.getState().sidebarElements.worktrees).toBe(false);
    useUi.getState().toggleSidebarElement('worktrees');
    expect(useUi.getState().sidebarElements.worktrees).toBe(true);
  });

  it('resets all elements back to default visibility', () => {
    useUi.getState().setSidebarElement('branches', false);
    useUi.getState().setSidebarElement('remotes', false);
    useUi.getState().setSidebarElement('filter', false);

    expect(useUi.getState().sidebarElements.branches).toBe(false);
    expect(useUi.getState().sidebarElements.remotes).toBe(false);
    expect(useUi.getState().sidebarElements.filter).toBe(false);

    useUi.getState().resetSidebarElements();

    expect(useUi.getState().sidebarElements).toEqual(DEFAULT_SIDEBAR_ELEMENTS);
  });

  it('orders sections by the stored order and appends missing ones', () => {
    expect(orderedIds(SIDEBAR_SECTIONS, [])).toEqual([...SIDEBAR_SECTIONS]);
    expect(orderedIds(SIDEBAR_SECTIONS, ['tags', 'tags', 'bogus', 'branches']).slice(0, 3)).toEqual([
      'tags',
      'branches',
      'changes',
    ]);
  });

  it('moves ids before or after a target', () => {
    const canonical = orderedIds(SIDEBAR_SECTIONS, []);
    expect(moveIdInOrder(canonical, 'tags', 'branches', 'before')).toEqual([
      'changes',
      'tags',
      'branches',
      'agents',
      'worktrees',
      'pullRequests',
      'issues',
      'remotes',
      'stashes',
      'submodules',
    ]);
    expect(moveIdInOrder(canonical, 'changes', 'submodules', 'after').at(-1)).toBe('changes');
    expect(moveIdInOrder(canonical, 'tags', 'tags', 'after')).toEqual(canonical);
  });

  it('stores and resets the section order', () => {
    useUi.getState().setSidebarSectionOrder(['tags', 'branches']);
    expect(useUi.getState().sidebarSectionOrder).toEqual(['tags', 'branches']);
    useUi.getState().resetSidebarSectionOrder();
    expect(useUi.getState().sidebarSectionOrder).toEqual([]);
  });

  it('updates element changes in store state', () => {
    useUi.getState().setSidebarElement('stashes', false);
    expect(useUi.getState().sidebarElements.stashes).toBe(false);
    expect(useUi.getState().sidebarElements.branches).toBe(true);
  });
});
