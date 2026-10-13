import { create } from 'zustand';
import {
  LINEAR_KEY_PROVIDER,
  fetchLinearMyIssues,
  fetchLinearProjects,
  type LinearIssue,
  type LinearProject,
} from '@darkmagicstudios/core';
import { ipc, isTauri } from '@/core/ipc';

const DEMO_PROJECTS: LinearProject[] = [
  { id: 'demo-project-1', name: 'Demo App' },
  { id: 'demo-project-2', name: 'Demo Infra' },
];

const DEMO_ISSUES: LinearIssue[] = [
  {
    id: 'demo-issue-1',
    identifier: 'DEM-42',
    title: 'Graph lanes overlap after a large octopus merge',
    description: 'Lane assignment collides when more than eight heads are visible. Reproducible in demo mode.',
    priority: 1,
    url: 'https://linear.app/demo/issue/DEM-42',
    branchName: '',
    stateName: 'In Progress',
    stateType: 'started',
    labels: ['bug', 'graph'],
    projectId: 'demo-project-1',
    updatedAt: 1791033600,
  },
  {
    id: 'demo-issue-2',
    identifier: 'DEM-43',
    title: 'Support jumping to a commit by SHA prefix',
    description: '',
    priority: 2,
    url: 'https://linear.app/demo/issue/DEM-43',
    branchName: '',
    stateName: 'Todo',
    stateType: 'unstarted',
    labels: ['enhancement'],
    projectId: 'demo-project-1',
    updatedAt: 1790947200,
  },
  {
    id: 'demo-issue-3',
    identifier: 'DEM-44',
    title: 'Document the Linear worktree flow',
    description: 'Write down how a Linear issue becomes a worktree branch and agent prompt.',
    priority: 3,
    url: 'https://linear.app/demo/issue/DEM-44',
    branchName: '',
    stateName: 'Backlog',
    stateType: 'backlog',
    labels: [],
    projectId: 'demo-project-1',
    updatedAt: 1790860800,
  },
];

interface LinearState {
  hasKey: boolean | null;
  keyChecked: boolean;
  projects: LinearProject[];
  projectsLoading: boolean;
  projectsError: string | null;
  issuesByProject: Record<string, LinearIssue[]>;
  issuesLoadingByProject: Record<string, boolean>;
  issuesErrorByProject: Record<string, string | null>;
  checkKey: () => Promise<boolean>;
  setHasKey: (value: boolean) => void;
  loadProjects: () => Promise<void>;
  loadIssues: (projectId: string) => Promise<void>;
  issuesFor: (projectId: string | null) => LinearIssue[];
  reset: () => void;
}

async function readKey(): Promise<string | null> {
  const key = await ipc.aiKeyGet(LINEAR_KEY_PROVIDER);
  return key?.trim() ? key : null;
}

export const useLinear = create<LinearState>((set, get) => ({
  hasKey: null,
  keyChecked: false,
  projects: [],
  projectsLoading: false,
  projectsError: null,
  issuesByProject: {},
  issuesLoadingByProject: {},
  issuesErrorByProject: {},

  checkKey: async () => {
    if (!isTauri()) {
      set({ hasKey: true, keyChecked: true });
      return true;
    }
    try {
      const key = await readKey();
      set({ hasKey: key !== null, keyChecked: true });
      return key !== null;
    } catch {
      set({ hasKey: false, keyChecked: true });
      return false;
    }
  },

  setHasKey: (value) => set({ hasKey: value, keyChecked: true }),

  loadProjects: async () => {
    if (get().projectsLoading) return;
    if (!isTauri()) {
      set({ projects: DEMO_PROJECTS, projectsError: null, hasKey: true, keyChecked: true });
      return;
    }
    set({ projectsLoading: true, projectsError: null });
    try {
      const key = await readKey();
      if (!key) {
        set({ projectsLoading: false, hasKey: false, keyChecked: true });
        return;
      }
      const projects = await fetchLinearProjects((request) => ipc.httpRequest(request), key);
      set({ projects, projectsLoading: false, hasKey: true, keyChecked: true });
    } catch (error) {
      const message = (error as { message?: string }).message ?? String(error);
      set({
        projectsLoading: false,
        projectsError: message,
        hasKey: message.includes('API key') ? false : get().hasKey,
        keyChecked: true,
      });
    }
  },

  loadIssues: async (projectId) => {
    if (get().issuesLoadingByProject[projectId]) return;
    if (!isTauri()) {
      set((s) => ({
        issuesByProject: { ...s.issuesByProject, [projectId]: DEMO_ISSUES },
        issuesErrorByProject: { ...s.issuesErrorByProject, [projectId]: null },
        hasKey: true,
        keyChecked: true,
      }));
      return;
    }
    set((s) => ({
      issuesLoadingByProject: { ...s.issuesLoadingByProject, [projectId]: true },
      issuesErrorByProject: { ...s.issuesErrorByProject, [projectId]: null },
    }));
    try {
      const key = await readKey();
      if (!key) {
        set((s) => ({
          issuesLoadingByProject: { ...s.issuesLoadingByProject, [projectId]: false },
          hasKey: false,
          keyChecked: true,
        }));
        return;
      }
      const issues = await fetchLinearMyIssues((request) => ipc.httpRequest(request), key, projectId);
      set((s) => ({
        issuesByProject: { ...s.issuesByProject, [projectId]: issues },
        issuesLoadingByProject: { ...s.issuesLoadingByProject, [projectId]: false },
        hasKey: true,
        keyChecked: true,
      }));
    } catch (error) {
      const message = (error as { message?: string }).message ?? String(error);
      set((s) => ({
        issuesLoadingByProject: { ...s.issuesLoadingByProject, [projectId]: false },
        issuesErrorByProject: { ...s.issuesErrorByProject, [projectId]: message },
        hasKey: message.includes('API key') ? false : s.hasKey,
        keyChecked: true,
      }));
    }
  },

  issuesFor: (projectId) => {
    if (!projectId) return [];
    return get().issuesByProject[projectId] ?? [];
  },

  reset: () =>
    set({
      hasKey: null,
      keyChecked: false,
      projects: [],
      projectsLoading: false,
      projectsError: null,
      issuesByProject: {},
      issuesLoadingByProject: {},
      issuesErrorByProject: {},
    }),
}));
