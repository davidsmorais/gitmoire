import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SIDEBAR_ELEMENTS,
  SIDEBAR_ELEMENT_LABELS,
  useUi,
  type SidebarElementsVisibility,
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

  it('updates element changes in store state', () => {
    useUi.getState().setSidebarElement('stashes', false);
    expect(useUi.getState().sidebarElements.stashes).toBe(false);
    expect(useUi.getState().sidebarElements.branches).toBe(true);
  });
});
