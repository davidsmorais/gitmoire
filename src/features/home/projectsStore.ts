import { create } from 'zustand';
import type {
  DiscoveredRepo,
  ProjectDirectory,
  ProjectsState,
  RepoLogo,
  RepoLogoSource,
} from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

export interface ProjectGroup {
  directory: ProjectDirectory;
  repos: DiscoveredRepo[];
}

export function groupDiscoveries(
  directories: ProjectDirectory[],
  discoveries: DiscoveredRepo[],
): ProjectGroup[] {
  const byDirectory = new Map<string, DiscoveredRepo[]>();
  for (const repo of discoveries) {
    const bucket = byDirectory.get(repo.directoryId);
    if (bucket) bucket.push(repo);
    else byDirectory.set(repo.directoryId, [repo]);
  }
  return directories.map((directory) => ({
    directory,
    repos: byDirectory.get(directory.id) ?? [],
  }));
}

export function logoMapFromLogos(logos: RepoLogo[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const logo of logos) map[logo.repoPath] = logo.dataUrl;
  return map;
}

export function normalizeRepoPath(p: string): string {
  return p
    .replace(/^\\\\\?\\/, '') // strip Windows \\?\ UNC prefix
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
}

export function uniqueRepoPaths(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const path of paths) {
    const key = normalizeRepoPath(path);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(path);
  }
  return unique;
}

export function logoFromMap(
  logos: Record<string, string>,
  repoPath: string,
): string | undefined {
  const direct = logos[repoPath];
  if (direct) return direct;
  const needle = normalizeRepoPath(repoPath);
  for (const [key, value] of Object.entries(logos)) {
    if (normalizeRepoPath(key) === needle) return value;
  }
  return undefined;
}

const projectsState = (state: ProjectsState) => ({
  directories: state.directories,
  logos: logoMapFromLogos(state.logos),
  error: null,
});

let loadInFlight: Promise<void> | null = null;

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return String(error);
}

interface ProjectsStoreState {
  directories: ProjectDirectory[];
  logos: Record<string, string>;
  discoveries: DiscoveredRepo[];
  loading: boolean;
  scanning: boolean;
  error: string | null;
  load: () => Promise<void>;
  addDirectory: (path: string) => Promise<void>;
  removeDirectory: (id: string) => Promise<void>;
  scan: () => Promise<void>;
  setLogo: (
    repoPath: string,
    dataUrl: string,
    source: RepoLogoSource,
    sourcePath: string,
  ) => Promise<void>;
  clearLogo: (repoPath: string) => Promise<void>;
  logoFor: (repoPath: string) => string | undefined;
}

export const useProjects = create<ProjectsStoreState>((set, get) => ({
  directories: [],
  logos: {},
  discoveries: [],
  loading: false,
  scanning: false,
  error: null,

  load: async () => {
    if (loadInFlight) return loadInFlight;
    loadInFlight = (async () => {
      set({ loading: true, error: null });
      try {
        const state = await ipc.projectsList();
        set({ ...projectsState(state), loading: false });
      } catch (error) {
        set({ loading: false, error: messageOf(error) });
      } finally {
        loadInFlight = null;
      }
    })();
    return loadInFlight;
  },

  addDirectory: async (path) => {
    try {
      const state = await ipc.projectsAddDirectory(path);
      set(projectsState(state));
      await get().scan();
    } catch (error) {
      set({ error: messageOf(error) });
      throw error;
    }
  },

  removeDirectory: async (id) => {
    try {
      const state = await ipc.projectsRemoveDirectory(id);
      set(projectsState(state));
      await get().scan();
    } catch (error) {
      set({ error: messageOf(error) });
      throw error;
    }
  },

  scan: async () => {
    set({ scanning: true, error: null });
    try {
      const discoveries = await ipc.projectsScan();
      set({ discoveries, scanning: false });
    } catch (error) {
      set({ scanning: false, error: messageOf(error) });
    }
  },

  setLogo: async (repoPath, dataUrl, source, sourcePath) => {
    try {
      const state = await ipc.projectsSetLogo(repoPath, dataUrl, source, sourcePath);
      set(projectsState(state));
    } catch (error) {
      set({ error: messageOf(error) });
      throw error;
    }
  },

  clearLogo: async (repoPath) => {
    try {
      const state = await ipc.projectsClearLogo(repoPath);
      set(projectsState(state));
    } catch (error) {
      set({ error: messageOf(error) });
      throw error;
    }
  },

  logoFor: (repoPath) => logoFromMap(get().logos, repoPath),
}));
