import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DiscoveredRepo, ProjectDirectory, RepoLogo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import {
  groupDiscoveries,
  logoFromMap,
  logoMapFromLogos,
  normalizeRepoPath,
  uniqueRepoPaths,
  useProjects,
} from '@/features/home/projectsStore';

const DIRECTORIES: ProjectDirectory[] = [
  { id: 'a', path: '/work/a', name: 'a' },
  { id: 'b', path: '/work/b', name: 'b' },
  { id: 'empty', path: '/work/empty', name: 'empty' },
];

const DISCOVERIES: DiscoveredRepo[] = [
  { path: '/work/a/one', name: 'one', directoryId: 'a', directoryPath: '/work/a' },
  { path: '/work/b/two', name: 'two', directoryId: 'b', directoryPath: '/work/b' },
  { path: '/work/a/three', name: 'three', directoryId: 'a', directoryPath: '/work/a' },
  { path: '/work/ghost/four', name: 'four', directoryId: 'ghost', directoryPath: '/work/ghost' },
];

describe('groupDiscoveries', () => {
  it('groups repositories under their directory in directory order', () => {
    const groups = groupDiscoveries(DIRECTORIES, DISCOVERIES);
    expect(groups.map((group) => group.directory.id)).toEqual(['a', 'b', 'empty']);
    expect(groups[0].repos.map((repo) => repo.name)).toEqual(['one', 'three']);
    expect(groups[1].repos.map((repo) => repo.name)).toEqual(['two']);
  });

  it('keeps directories with no repositories as empty groups', () => {
    const groups = groupDiscoveries(DIRECTORIES, DISCOVERIES);
    expect(groups[2].directory.id).toBe('empty');
    expect(groups[2].repos).toEqual([]);
  });

  it('drops discoveries whose directory is no longer registered', () => {
    const groups = groupDiscoveries(DIRECTORIES, DISCOVERIES);
    const paths = groups.flatMap((group) => group.repos.map((repo) => repo.path));
    expect(paths).not.toContain('/work/ghost/four');
    expect(paths).toEqual(['/work/a/one', '/work/a/three', '/work/b/two']);
  });

  it('returns one group per directory when nothing has been scanned yet', () => {
    const groups = groupDiscoveries(DIRECTORIES, []);
    expect(groups).toHaveLength(DIRECTORIES.length);
    expect(groups.every((group) => group.repos.length === 0)).toBe(true);
  });
});

describe('logoMapFromLogos', () => {
  it('derives a record keyed by repository path', () => {
    const logos: RepoLogo[] = [
      { repoPath: '/work/a/one', dataUrl: 'data:image/svg+xml,one', source: 'file', sourcePath: '/tmp/one.svg' },
      { repoPath: '/work/a/three', dataUrl: 'data:image/svg+xml,three', source: 'repo', sourcePath: 'docs/logo.svg' },
    ];
    expect(logoMapFromLogos(logos)).toEqual({
      '/work/a/one': 'data:image/svg+xml,one',
      '/work/a/three': 'data:image/svg+xml,three',
    });
  });

  it('lets the last logo for a path win', () => {
    const logos: RepoLogo[] = [
      { repoPath: '/work/a/one', dataUrl: 'old', source: 'file', sourcePath: '/tmp/old.svg' },
      { repoPath: '/work/a/one', dataUrl: 'new', source: 'file', sourcePath: '/tmp/new.svg' },
    ];
    expect(logoMapFromLogos(logos)['/work/a/one']).toBe('new');
  });
});

describe('logoFromMap', () => {
  it('returns the data URL for an exact path', () => {
    expect(logoFromMap({ '/work/a/one': 'url' }, '/work/a/one')).toBe('url');
  });

  it('falls back to the path without trailing separators', () => {
    expect(logoFromMap({ '/work/a/one': 'url' }, '/work/a/one/')).toBe('url');
    expect(logoFromMap({ '/work/a/one': 'url' }, '/work/a/one\\')).toBe('url');
  });

  it('returns undefined when no logo is registered', () => {
    expect(logoFromMap({}, '/work/a/one')).toBeUndefined();
    expect(logoFromMap({ '/work/a/one': 'url' }, '/work/a/two')).toBeUndefined();
  });
});

describe('uniqueRepoPaths', () => {
  it('collapses Windows separator, casing and trailing-slash variants', () => {
    expect(
      uniqueRepoPaths(['C:\\dev\\gitmoire', 'c:/dev/gitmoire/', 'C:/dev/other']),
    ).toEqual(['C:\\dev\\gitmoire', 'C:/dev/other']);
  });

  it('keeps the first spelling and the original order', () => {
    const paths = uniqueRepoPaths(['/work/b/', '/work/a', '/work/b', '/work/a/']);
    expect(paths).toEqual(['/work/b/', '/work/a']);
  });

  it('normalizes stripped windows prefixes', () => {
    expect(normalizeRepoPath('\\\\?\\C:\\dev\\gitmoire')).toBe('c:/dev/gitmoire');
  });
});

describe('projects store', () => {
  beforeEach(() => {
    useProjects.setState({
      directories: [],
      logos: {},
      discoveries: [],
      loading: false,
      scanning: false,
      error: null,
    });
  });

  it('resolves logoFor through the derived logo map', () => {
    useProjects.setState({ logos: { '/work/a/one': 'url' } });
    expect(useProjects.getState().logoFor('/work/a/one')).toBe('url');
    expect(useProjects.getState().logoFor('/work/a/one/')).toBe('url');
    expect(useProjects.getState().logoFor('/work/a/two')).toBeUndefined();
  });

  it('loads directories and logos through the demo IPC layer', async () => {
    await useProjects.getState().load();
    const state = useProjects.getState();
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.directories.length).toBeGreaterThan(0);
  });

  it('coalesces concurrent loads into a single projects_list call', async () => {
    const spy = vi.spyOn(ipc, 'projectsList');
    await Promise.all([useProjects.getState().load(), useProjects.getState().load()]);
    expect(spy).toHaveBeenCalledTimes(1);
    const state = useProjects.getState();
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.directories.length).toBeGreaterThan(0);
    spy.mockRestore();
  });

  it('runs a fresh projects_list call after the in-flight load settles', async () => {
    const spy = vi.spyOn(ipc, 'projectsList');
    await useProjects.getState().load();
    await useProjects.getState().load();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });

  it('scans demo directories into a flat discovery list', async () => {
    await useProjects.getState().load();
    await useProjects.getState().scan();
    const state = useProjects.getState();
    expect(state.scanning).toBe(false);
    expect(state.discoveries.length).toBeGreaterThan(0);
    expect(state.discoveries.every((repo) => repo.directoryId.length > 0)).toBe(true);
  });
});
