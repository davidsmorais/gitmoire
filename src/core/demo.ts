import type { DiscardSnapshot, EditorInfo, OpOutcome, ReflogPreview } from './ipc';
import type { BlameHunk, FileBlame } from '@darkmagicstudios/core';
import { fileDiffToPatch, splitCommitMessage } from '@darkmagicstudios/core';
import type { ReplayCommit, ReplayQuery } from '@darkmagicstudios/core';
import type {
  LfsSnapshot,
  WorkingStat,
  WorkingStatFile,
  BranchInfo,
  BatchCommit,
  BisectMark,
  BisectState,
  CliAgentInfo,
  CliRunResult,
  CommitFileInfo,
  CommitInfo,
  CreatedCommit,
  DiscoveredRepo,
  FileDiff,
  HistoryPage,
  HistoryQuery,
  HttpRequest,
  HttpResponse,
  HerdrLayoutAddOptions,
  HerdrLayoutPreview,
  HerdrLayoutRemovePlan,
  HerdrLayoutRun,
  InstalledHerdrLayout,
  ProjectDirectory,
  ProjectsState,
  RebaseTodoEntry,
  ReflogEntry,
  ReflogRestoreMode,
  ReflogRestoreResult,
  RecentRepository,
  RepoLogo,
  RepoLogoSource,
  RemoteInfo,
  RepositoryInfo,
  HookInfo,
  StashInfo,
  StatusSummary,
  TagInfo,
  WorkUnitFile,
  WorktreeInfo,
  HistoryPosition,
  HistorySearch,
  HistorySearchQuery,
  ConflictFile,
} from '@darkmagicstudios/core';

const AUTHORS = [
  { name: 'Sokha Chan', email: 'sokha@gitmoire.dev' },
  { name: 'Dara Kim', email: 'dara@gitmoire.dev' },
  { name: 'Maly Sok', email: 'maly@gitmoire.dev' },
];

const SUBJECTS = [
  'feat(graph): virtualize commit rows',
  'fix(diff): handle renamed files in word diff',
  'refactor(core): extract lane allocator',
  'perf(history): lazy-load decorations',
  'feat(stash): quick apply from sidebar',
  'fix(remote): retry ssh agent auth once',
  'docs: update architecture overview',
  'test(conflicts): cover diff3 markers',
  'style(inspector): tighten spacing rhythm',
  'feat(ai): provider registry + adapters',
];

function makeCommits(count: number): CommitInfo[] {
  const commits: CommitInfo[] = [];
  const now = 1754200000;
  for (let i = 0; i < count; i++) {
    const oid = `${(count - i).toString(16).padStart(6, '0')}${'a'.repeat(34)}`;
    const author = AUTHORS[i % AUTHORS.length];
    const isMerge = i % 9 === 4 && i + 8 < count;
    const parents = [
      `${(count - i - 1).toString(16).padStart(6, '0')}${'a'.repeat(34)}`,
    ];
    if (isMerge) {
      parents.push(`${(count - i - 3).toString(16).padStart(6, '0')}${'a'.repeat(34)}`);
    }
    commits.push({
      oid,
      shortOid: oid.slice(0, 8),
      summary: isMerge
        ? `Merge branch 'feature/lane-${i % 5}'`
        : SUBJECTS[i % SUBJECTS.length],
      body: i % 6 === 0 ? 'Detailed explanation of the change,\nwrapped at 72 columns.' : '',
      author: { ...author, time: now - i * 5400 },
      committer: { ...author, time: now - i * 5400 },
      parents: i === count - 1 ? [] : parents,
      refs:
        i === 0
          ? [
              { kind: 'localBranch', name: 'refs/heads/hotfix/lane-colors', shorthand: 'hotfix/lane-colors' },
              { kind: 'localBranch', name: 'refs/heads/main', shorthand: 'main' },
            ]
          : i === 2
            ? [
                { kind: 'remoteBranch', name: 'refs/remotes/origin/main', shorthand: 'origin/main' },
                { kind: 'tag', name: 'refs/tags/v0.4.0', shorthand: 'v0.4.0' },
              ]
            : i === 5
              ? [{ kind: 'stash', name: 'stash@{0}', shorthand: 'WIP on main: experiment with lane colors' }]
              : i === 7
                ? [
                    { kind: 'localBranch', name: 'refs/heads/feature/diff-viewer', shorthand: 'feature/diff-viewer' },
                    { kind: 'localBranch', name: 'refs/heads/release/0.4', shorthand: 'release/0.4' },
                  ]
                : [],
      isHead: i === 0,
      onRemote: i >= 2,
    });
  }
  return commits;
}

const ALL_COMMITS = makeCommits(400);

export function demoCommitInfo(oid: string): CommitInfo {
  const needle = oid.trim().toLowerCase();
  const exact = ALL_COMMITS.find((c) => c.oid === needle);
  if (exact) return exact;
  const partial = needle ? ALL_COMMITS.find((c) => c.oid.startsWith(needle)) : undefined;
  if (partial) return partial;
  throw new Error(`the commit ${oid} was not found in this repository`);
}

export function demoAmendHeadMessage(message: string): void {
  const head = ALL_COMMITS[0];
  if (!head) return;
  const { summary, body } = splitCommitMessage(message);
  head.summary = summary;
  head.body = body;
}

export function demoApplyRewords(todo: RebaseTodoEntry[]): void {
  for (const entry of todo) {
    if (entry.action !== 'reword' || !entry.message?.trim()) continue;
    const commit = ALL_COMMITS.find((c) => c.oid === entry.oid);
    if (!commit) continue;
    const { summary, body } = splitCommitMessage(entry.message.trim());
    commit.summary = summary;
    commit.body = body;
  }
}

export const demoRepo: RepositoryInfo = {
  path: '/Users/demo/projects/gitmoire',
  name: 'gitmoire (demo)',
  headBranch: 'main',
  headOid: ALL_COMMITS[0].oid,
  isDetached: false,
  isBare: false,
  state: 'clean',
  isWorktree: false,
  mainPath: null,
};

export const demoRepoAt = (path: string): RepositoryInfo => {
  if (!path || path === demoRepo.path) return demoRepo;
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path;
  return { ...demoRepo, path, name };
};

export const demoRecents: RecentRepository[] = [
  { path: '/Users/demo/projects/gitmoire', name: 'gitmoire', lastOpenedAt: 1754200000, openCount: 42, terminalCount: 18 },
  { path: '/Users/demo/projects/temple-ui', name: 'temple-ui', lastOpenedAt: 1754100000, openCount: 27, terminalCount: 31 },
  { path: '/Users/demo/work/api-gateway', name: 'api-gateway', lastOpenedAt: 1753900000, openCount: 12, terminalCount: 9 },
];

const DEMO_PROJECT_DIRECTORIES: ProjectDirectory[] = [
  { id: 'demo-projects', path: '/Users/demo/projects', name: 'projects' },
  { id: 'demo-work', path: '/Users/demo/work', name: 'work' },
];

const DEMO_DISCOVERIES: DiscoveredRepo[] = [
  { path: '/Users/demo/projects/gitmoire', name: 'gitmoire', directoryId: 'demo-projects', directoryPath: '/Users/demo/projects' },
  { path: '/Users/demo/projects/temple-ui', name: 'temple-ui', directoryId: 'demo-projects', directoryPath: '/Users/demo/projects' },
  { path: '/Users/demo/projects/tools/graph-kit', name: 'graph-kit', directoryId: 'demo-projects', directoryPath: '/Users/demo/projects' },
  { path: '/Users/demo/work/api-gateway', name: 'api-gateway', directoryId: 'demo-work', directoryPath: '/Users/demo/work' },
];

const DEMO_REPO_IMAGES = ['docs/assets/logo.svg', 'public/icon.png', 'assets/wordmark.svg'];

const DEMO_LOGO_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI5NiIgaGVpZ2h0PSI5NiIgdmlld0JveD0iMCAwIDk2IDk2Ij48cmVjdCB3aWR0aD0iOTYiIGhlaWdodD0iOTYiIHJ4PSIxOCIgZmlsbD0iaHNsKDI3MSA2OCUgNDIlKSIvPjxwYXRoIGQ9Ik0yOCA2OFYyOGgxMGwxMCAxOCAxMC0xOGgxMHY0MEg1OFY0NmwtMTAgMTctMTAtMTd2MjJ6IiBmaWxsPSIjZmZmZmZmIi8+PC9zdmc+';

const DEMO_LOGOS = new Map<string, RepoLogo>([
  [
    demoRepo.path,
    {
      repoPath: demoRepo.path,
      dataUrl: DEMO_LOGO_DATA_URL,
      source: 'file',
      sourcePath: 'docs/assets/logo.svg',
    },
  ],
]);

const DEMO_HERDR_LAYOUTS: InstalledHerdrLayout[] = [];

export function demoProjectsState(): ProjectsState {
  return {
    directories: DEMO_PROJECT_DIRECTORIES.map((directory) => ({ ...directory })),
    logos: [...DEMO_LOGOS.values()].map((logo) => ({ ...logo })),
    herdrLayouts: DEMO_HERDR_LAYOUTS.map((layout) => ({ ...layout })),
  };
}

function demoHerdrLayoutName(source: string, layout?: string | null): string {
  if (layout?.trim()) return layout.trim();
  const slug = source.trim().replace(/\/+$/, '').split(/[\\/]/).pop() ?? 'layout';
  return slug.replace(/\.git$/, '').replace(/--.*$/, '') || 'layout';
}

function demoHerdrFind(target: string): InstalledHerdrLayout | undefined {
  return DEMO_HERDR_LAYOUTS.find(
    (layout) =>
      layout.layoutName === target ||
      layout.sourceLayoutName === target ||
      layout.source === target,
  );
}

export function demoHerdrLayoutPreview(options: HerdrLayoutAddOptions): HerdrLayoutPreview {
  const name = demoHerdrLayoutName(options.source, options.layout);
  return {
    ok: true,
    output: [
      `layout: ${name} (demo)`,
      'audit:',
      '  runs programs: git, gh',
      '  network: yes (fetch)',
      '  credentials: none detected',
      '  writes outside Herdr home: none detected',
      'install plan:',
      `  layout ${name} -> layouts/${name}.json`,
      '  mod demo-mod -> mods/demo-mod',
      'dry run: nothing was changed',
    ].join('\n'),
    layouts: [name],
    commit: '0000000000000000000000000000000000000000',
    clonePath: `/Users/demo/.config/gitmoire/herdr-layouts/${name}`,
  };
}

export function demoHerdrLayoutAdd(options: HerdrLayoutAddOptions): HerdrLayoutRun {
  const name = demoHerdrLayoutName(options.source, options.layout);
  const entry: InstalledHerdrLayout = {
    source: options.source.trim(),
    url: options.source.includes('://') ? options.source : `https://github.com/${options.source}.git`,
    clonePath: `/Users/demo/.config/gitmoire/herdr-layouts/${name}`,
    commit: '0000000000000000000000000000000000000000',
    sourceLayoutName: name,
    layoutName: name,
    mods: ['demo-mod'],
    keysSections: [],
    statusline: null,
    installedAt: Math.floor(Date.now() / 1000),
    checkFailed: false,
  };
  const index = DEMO_HERDR_LAYOUTS.findIndex((layout) => layout.clonePath === entry.clonePath);
  if (index >= 0) DEMO_HERDR_LAYOUTS.splice(index, 1, entry);
  else DEMO_HERDR_LAYOUTS.push(entry);
  return {
    code: 0,
    output: `installed as layout ${name}\nswitched Herdr to layout ${name}`,
  };
}

export function demoHerdrLayoutSwitch(target: string): HerdrLayoutRun {
  const entry = demoHerdrFind(target);
  if (!entry) return { code: 1, output: `no installed Herdr layout matches ${target}` };
  return { code: 0, output: `switched Herdr to layout ${entry.layoutName}` };
}

export function demoHerdrLayoutUpdate(target: string | null): HerdrLayoutRun {
  const entry = target ? demoHerdrFind(target) : DEMO_HERDR_LAYOUTS[0];
  if (!entry) return { code: 1, output: 'no Herdr layouts installed via gitmoire' };
  return { code: 0, output: `${entry.layoutName}: already up to date` };
}

export function demoHerdrLayoutRemovePlan(
  target: string,
  force: boolean,
): HerdrLayoutRemovePlan {
  const entry = demoHerdrFind(target);
  if (!entry) throw new Error(`no installed Herdr layout matches ${target}`);
  return {
    entry: { ...entry },
    files: [
      `~/.config/herdr-app/layouts/${entry.layoutName}.json`,
      ...entry.mods.map((mod) => `~/.config/herdr-app/mods/${mod}`),
    ],
    kept: force ? [] : [],
  };
}

export function demoHerdrLayoutRemove(target: string, _force: boolean): HerdrLayoutRun {
  const entry = demoHerdrFind(target);
  if (!entry) return { code: 1, output: `no installed Herdr layout matches ${target}` };
  DEMO_HERDR_LAYOUTS.splice(DEMO_HERDR_LAYOUTS.indexOf(entry), 1);
  return { code: 0, output: `removed layout ${entry.layoutName}` };
}

function demoDirectoryId(path: string): string {
  const slug = path
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `demo-${slug || 'directory'}`;
}

export function demoAddDirectory(path: string): ProjectsState {
  const trimmed = path.trim();
  if (trimmed) {
    const id = demoDirectoryId(trimmed);
    if (!DEMO_PROJECT_DIRECTORIES.some((directory) => directory.id === id)) {
      DEMO_PROJECT_DIRECTORIES.push({
        id,
        path: trimmed,
        name: trimmed.split(/[\\/]/).filter(Boolean).pop() ?? trimmed,
      });
    }
  }
  return demoProjectsState();
}

export function demoRemoveDirectory(id: string): ProjectsState {
  const index = DEMO_PROJECT_DIRECTORIES.findIndex((directory) => directory.id === id);
  if (index >= 0) DEMO_PROJECT_DIRECTORIES.splice(index, 1);
  for (let i = DEMO_DISCOVERIES.length - 1; i >= 0; i -= 1) {
    if (DEMO_DISCOVERIES[i].directoryId === id) DEMO_DISCOVERIES.splice(i, 1);
  }
  return demoProjectsState();
}

export function demoScan(): DiscoveredRepo[] {
  const known = new Set(DEMO_PROJECT_DIRECTORIES.map((directory) => directory.id));
  return DEMO_DISCOVERIES.filter((repo) => known.has(repo.directoryId)).map((repo) => ({ ...repo }));
}

export function demoSetLogo(
  repoPath: string,
  dataUrl: string,
  source: RepoLogoSource,
  sourcePath: string,
): ProjectsState {
  DEMO_LOGOS.set(repoPath, { repoPath, dataUrl, source, sourcePath });
  return demoProjectsState();
}

export function demoClearLogo(repoPath: string): ProjectsState {
  DEMO_LOGOS.delete(repoPath);
  return demoProjectsState();
}

export function demoRepoImages(_path: string): string[] {
  return [...DEMO_REPO_IMAGES];
}

export function demoImageDataUrl(path: string, repoPath: string | null): string {
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? 'image';
  const label = name.replace(/[<>&"']/g, '').slice(0, 20);
  const hue = [...`${repoPath ?? ''}:${path}`].reduce(
    (acc, char) => (acc * 31 + char.charCodeAt(0)) % 360,
    7,
  );
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">` +
    `<rect width="96" height="96" rx="16" fill="hsl(${hue} 68% 42%)"/>` +
    `<text x="48" y="55" font-family="system-ui,sans-serif" font-size="15" font-weight="600" ` +
    `fill="white" text-anchor="middle">${label}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export function demoReplay(query: ReplayQuery): ReplayCommit[] {
  let commits = [...ALL_COMMITS].reverse();
  const find = (rev: string | undefined) => {
    const q = rev?.trim().toLowerCase();
    if (!q) return -1;
    const refOid =
      q === 'head'
        ? demoRepo.headOid
        : (demoBranches.find((b) => b.name.toLowerCase() === q)?.targetOid ?? demoTags.find((t) => t.name.toLowerCase() === q)?.targetOid);
    const index = commits.findIndex((c) => (refOid ? c.oid === refOid : c.oid.startsWith(q) || c.refs.some((r) => r.shorthand.toLowerCase() === q)));
    if (index < 0) throw new Error(`revision '${rev?.trim()}' not found`);
    return index;
  };
  const to = find(query.to);
  const from = find(query.from);
  if (from >= 0 && to >= 0 && from > to) throw new Error('the start commit is not an ancestor of the end commit');
  commits = commits.slice(Math.max(0, from), to >= 0 ? to + 1 : commits.length);
  commits = commits.filter(
    (c) => (query.since === undefined || c.committer.time >= query.since) && (query.until === undefined || c.committer.time <= query.until),
  );
  const limit = query.limit ?? commits.length;
  return commits.slice(Math.max(0, commits.length - limit)).map((c) => ({
    oid: c.oid,
    summary: c.summary,
    author: c.author.name,
    time: c.committer.time,
    parents: c.parents,
    refs: c.refs,
  }));
}

export function demoHistory(query: HistoryQuery): HistoryPage {
  let commits = ALL_COMMITS;
  if (query.search) {
    const q = query.search.toLowerCase();
    commits = commits.filter(
      (c) => c.summary.toLowerCase().includes(q) || c.oid.startsWith(q),
    );
  }
  if (query.author) {
    const q = query.author.toLowerCase();
    commits = commits.filter((c) => c.author.name.toLowerCase().includes(q));
  }
  const page = commits.slice(query.skip, query.skip + query.limit);
  return { commits: page, hasMore: query.skip + query.limit < commits.length, total: commits.length };
}

export function demoHistorySearch(query: HistorySearchQuery): HistorySearch {
  const q = query.search.trim().toLowerCase();
  const author = query.author?.trim().toLowerCase() ?? '';
  const matches: HistoryPosition[] = [];
  if (q || author) {
    ALL_COMMITS.forEach((c, index) => {
      const textOk = !q || c.summary.toLowerCase().includes(q) || c.oid.includes(q);
      const authorOk = !author || c.author.name.toLowerCase().includes(author);
      if (textOk && authorOk) matches.push({ index, oid: c.oid });
    });
  }
  return { matches, truncated: false };
}

export function demoHistoryPosition(rev: string): { index: number; oid: string } | null {
  const needle = rev.trim().toLowerCase();
  const index = ALL_COMMITS.findIndex((c) => c.oid.startsWith(needle));
  return index === -1 ? null : { index, oid: ALL_COMMITS[index].oid };
}

const hashPath = (path: string): number => {
  let h = 2166136261;
  for (let i = 0; i < path.length; i++) h = Math.imul(h ^ path.charCodeAt(i), 16777619);
  return h >>> 0;
};

const DEMO_STAT_FILES = [
  'src/features/graph/CommitGraph.tsx',
  'src/core/ipc.ts',
  'src/features/agents/AgentsSidebar.tsx',
  'src-tauri/src/core/stage.rs',
  'README.md',
  'src/assets/logo.png',
];

export const demoWorkingStat = (path: string): WorkingStat => {
  const seed = hashPath(path);
  const count = seed % 5;
  const files: WorkingStatFile[] = [];
  for (let i = 0; i < count; i++) {
    const n = hashPath(`${path}:${i}`);
    const name = DEMO_STAT_FILES[(seed + i) % DEMO_STAT_FILES.length];
    const isBinary = name.endsWith('.png');
    const status = n % 7 === 0 ? 'new' : n % 11 === 0 ? 'deleted' : 'modified';
    files.push({
      path: name,
      oldPath: null,
      status,
      staged: n % 3 === 0,
      unstaged: n % 3 !== 0 || n % 2 === 0,
      additions: isBinary || status === 'deleted' ? 0 : 1 + (n % 60),
      deletions: isBinary || status === 'new' ? 0 : n % 25,
      isBinary,
    });
  }
  return {
    files,
    additions: files.reduce((a, f) => a + f.additions, 0),
    deletions: files.reduce((a, f) => a + f.deletions, 0),
  };
};

export const demoStatus: StatusSummary = {
  files: [
    { path: 'src/features/graph/CommitGraph.tsx', origPath: null, staged: 'modified', unstaged: null },
    { path: 'src/core/ipc.ts', origPath: null, staged: null, unstaged: 'modified' },
    { path: 'src/data/palette-seed.sql', origPath: null, staged: null, unstaged: 'modified' },
    { path: 'docs/Architecture.md', origPath: null, staged: null, unstaged: 'untracked' },
    {
      path: 'src/features/repository/components/working-copy/deeply/nested/WorkingCopyFileListItemContainerFactory.tsx',
      origPath: null,
      staged: null,
      unstaged: 'untracked',
    },
    { path: 'src/old-layout.tsx', origPath: null, staged: 'deleted', unstaged: null },
  ],
  branch: 'main',
  ahead: 2,
  behind: 0,
};

export const demoLfs: LfsSnapshot = {
  detected: true,
  available: false,
  version: null,
  paths: ['src/data/palette-seed.sql'],
};

const DEMO_NOW = Math.floor(Date.now() / 1000);
export const demoBranches: BranchInfo[] = [
  { name: 'main', isHead: true, isRemote: false, upstream: 'origin/main', ahead: 2, behind: 0, targetOid: ALL_COMMITS[0].oid, lastCommitTime: DEMO_NOW },
  { name: 'develop', isHead: false, isRemote: false, upstream: null, ahead: 0, behind: 0, targetOid: ALL_COMMITS[20].oid, lastCommitTime: DEMO_NOW - 86400 * 12 },
  { name: 'hotfix/lane-colors', isHead: false, isRemote: false, upstream: null, ahead: 0, behind: 0, targetOid: ALL_COMMITS[0].oid, lastCommitTime: DEMO_NOW - 86400 * 2 },
  { name: 'feature/diff-viewer', isHead: false, isRemote: false, upstream: null, ahead: 0, behind: 0, targetOid: ALL_COMMITS[7].oid, lastCommitTime: DEMO_NOW - 86400 * 30 },
  { name: 'release/0.4', isHead: false, isRemote: false, upstream: null, ahead: 0, behind: 0, targetOid: ALL_COMMITS[7].oid, lastCommitTime: DEMO_NOW - 86400 * 90 },
  { name: 'fix/stash-race', isHead: false, isRemote: false, upstream: null, ahead: 0, behind: 0, targetOid: ALL_COMMITS[12].oid, lastCommitTime: DEMO_NOW - 86400 * 5 },
  { name: 'origin/main', isHead: false, isRemote: true, upstream: null, ahead: 0, behind: 0, targetOid: ALL_COMMITS[2].oid, lastCommitTime: DEMO_NOW - 86400 },
];

const DEMO_REMOTES: RemoteInfo[] = [
  { name: 'origin', url: 'git@github.com:demo/gitmoire.git' },
];

export function demoRemotes(): RemoteInfo[] {
  return DEMO_REMOTES.map((remote) => ({ ...remote }));
}

const INVALID_REMOTE_NAME_CHARS = /[\s~^:?*\[\\\x00-\x1f\x7f]/;

function validDemoRemoteName(name: string): boolean {
  if (name.length === 0 || name === '.' || name === '..') return false;
  if (name.includes('/') || name.includes('..') || name.includes('@{')) return false;
  if (name.endsWith('.') || name.endsWith('.lock')) return false;
  if (INVALID_REMOTE_NAME_CHARS.test(name)) return false;
  return true;
}

export function demoAddRemote(name: string, url: string): RemoteInfo[] {
  const trimmedName = name.trim();
  const trimmedUrl = url.trim();
  if (!trimmedName || !trimmedUrl) {
    throw new Error('remote name and URL are both required');
  }
  if (!validDemoRemoteName(trimmedName)) {
    throw new Error(`'${trimmedName}' is not a valid remote name`);
  }
  if (DEMO_REMOTES.some((remote) => remote.name === trimmedName)) {
    throw new Error(`remote '${trimmedName}' already exists`);
  }
  DEMO_REMOTES.push({ name: trimmedName, url: trimmedUrl });
  demoBranches.push({
    name: `${trimmedName}/main`,
    isHead: false,
    isRemote: true,
    upstream: null,
    ahead: 0,
    behind: 0,
    targetOid: ALL_COMMITS[2].oid,
    lastCommitTime: Math.floor(Date.now() / 1000) - 86400,
  });
  return demoRemotes();
}

export function demoRemoveRemote(name: string): RemoteInfo[] {
  const index = DEMO_REMOTES.findIndex((remote) => remote.name === name);
  if (index >= 0) DEMO_REMOTES.splice(index, 1);
  for (let i = demoBranches.length - 1; i >= 0; i -= 1) {
    const branch = demoBranches[i];
    if (branch.isRemote && branch.name.startsWith(`${name}/`)) demoBranches.splice(i, 1);
  }
  return demoRemotes();
}

const demoRefIndex = (name: string): number => {
  const oid = demoBranches.find((b) => b.name === name)?.targetOid ?? demoTags.find((t) => t.name === name)?.targetOid;
  return oid ? ALL_COMMITS.findIndex((c) => c.oid === oid) : -1;
};

export function demoCanFastForward(target: string, source: string): boolean {
  const targetIndex = demoRefIndex(target);
  const sourceIndex = demoRefIndex(source);
  return targetIndex >= 0 && sourceIndex >= 0 && sourceIndex < targetIndex;
}

export const demoTags: TagInfo[] = [
  { name: 'v0.4.0', targetOid: ALL_COMMITS[2].oid, message: 'Release 0.4.0', isAnnotated: true },
  { name: 'v0.3.0', targetOid: ALL_COMMITS[40].oid, message: null, isAnnotated: false },
];

export const demoWorktrees: WorktreeInfo[] = [
  {
    name: 'gitmoire',
    displayName: 'gitmoire',
    path: '/Users/demo/projects/gitmoire',
    branch: 'main',
    headOid: ALL_COMMITS[0].oid,
    isMain: true,
    isCurrent: true,
    isLocked: false,
    isDetached: false,
    isMissing: false,
    isDirty: null,
    changedFileCount: null,
    isMerged: false,
  },
  {
    name: 'gitmoire-feature-diff-viewer',
    displayName: 'gitmoire-feature-diff-viewer',
    path: '/Users/demo/projects/gitmoire-feature-diff-viewer',
    branch: 'feature/diff-viewer',
    headOid: ALL_COMMITS[7].oid,
    isMain: false,
    isCurrent: false,
    isLocked: false,
    isDetached: false,
    isMissing: false,
    isDirty: true,
    changedFileCount: 3,
    isMerged: false,
  },
  {
    name: 'gitmoire-widget-polish',
    displayName: 'gitmoire-widget-polish',
    path: '/Users/demo/projects/gitmoire-widget-polish',
    branch: 'feature/widget-polish',
    headOid: ALL_COMMITS[30].oid,
    isMain: false,
    isCurrent: false,
    isLocked: false,
    isDetached: false,
    isMissing: false,
    isDirty: false,
    changedFileCount: 0,
    isMerged: true,
  },
  {
    name: 'gitmoire-fix-stash-race',
    displayName: 'gitmoire-fix-stash-race',
    path: '/Users/demo/projects/gitmoire-fix-stash-race',
    branch: 'fix/stash-race',
    headOid: ALL_COMMITS[12].oid,
    isMain: false,
    isCurrent: false,
    isLocked: false,
    isDetached: false,
    isMissing: true,
    isDirty: null,
    changedFileCount: null,
    isMerged: false,
  },
];

export const demoWorktreeEnvFiles: string[] = ['.env', '.env.local'];

export const demoWorktreeIgnoredFiles: string[] = ['.env'];

export const demoIgnoredDirs: string[] = ['dist', 'node_modules'];

const demoIgnoredTree: Record<string, Array<{ name: string; isDir: boolean }>> = {
  dist: [
    { name: 'assets', isDir: true },
    { name: 'bundle.js', isDir: false },
  ],
  'dist/assets': [{ name: 'logo.svg', isDir: false }],
  node_modules: [
    { name: '.cache', isDir: true },
    { name: 'react', isDir: true },
  ],
  'node_modules/.cache': [{ name: 'babel-loader.json', isDir: false }],
  'node_modules/react': [{ name: 'package.json', isDir: false }],
};

export function demoDirListing(dir: string): { entries: Array<{ name: string; isDir: boolean }>; truncated: boolean } {
  return { entries: demoIgnoredTree[dir] ?? [], truncated: false };
}

export function demoTextFile(file: string): string | null {
  if (file === 'package.json') {
    return `${JSON.stringify(
      {
        name: 'demo-repo',
        scripts: {
          dev: 'vite',
          build: 'tsc --noEmit && vite build',
          test: 'vitest run',
          lint: 'biome lint .',
        },
      },
      null,
      2,
    )}\n`;
  }
  if (file === 'Makefile') {
    return '.PHONY: build test\n\nbuild:\n\tpnpm build\n\ntest:\n\tpnpm test\n';
  }
  return null;
}

export const demoWorktreeFiles: string[] = [
  '.gitignore',
  'Makefile',
  'README.md',
  'package.json',
  'pnpm-lock.yaml',
  'scripts/build.sh',
  'scripts/setup.py',
  'tsconfig.json',
  'vite.config.ts',
  'docs/Architecture.md',
  'docs/UI-Guidelines.md',
  'src/main.tsx',
  'src/app/App.tsx',
  'src/core/ipc.ts',
  'src/core/demo.ts',
  'src/data/palette-seed.sql',
  'src/features/graph/CommitGraph.tsx',
  'src/features/graph/GraphRow.tsx',
  'src/features/graph/store.ts',
  'src/features/repository/RepositoryPage.tsx',
  'src/features/repository/store.ts',
  'src/features/repository/components/working-copy/deeply/nested/WorkingCopyFileListItemContainerFactory.tsx',
  'src/features/sidebar/Sidebar.tsx',
  'src/shared/utils.ts',
  'tests/unit/graphLayout.test.ts',
  'tests/e2e/smoke.spec.ts',
];

export const demoStashes: StashInfo[] = [
  { index: 0, message: 'WIP on main: experiment with lane colors', oid: ALL_COMMITS[5].oid },
];

export const demoHooks: HookInfo[] = [
  {
    name: 'pre-commit',
    path: '/repo/.husky/pre-commit',
    exists: true,
    enabled: true,
    executable: true,
    source: 'hooksPath',
    size: 128,
  },
  {
    name: 'commit-msg',
    path: '/repo/.husky/commit-msg',
    exists: true,
    enabled: true,
    executable: true,
    source: 'hooksPath',
    size: 96,
  },
  {
    name: 'pre-push',
    path: '/repo/.git/hooks/pre-push',
    exists: true,
    enabled: false,
    executable: false,
    source: 'gitdir',
    size: 64,
  },
];

export function demoHookSource(name: string): string {
  return `#!/bin/sh\n\necho "running ${name} in demo mode"\nexit 0\n`;
}

export const demoFileDiff: FileDiff = {
  path: 'src/features/graph/CommitGraph.tsx',
  oldPath: null,
  status: 'modified',
  isBinary: false,
  isImage: false,
  oldImage: null,
  newImage: null,
  additions: 16,
  deletions: 8,
  hunks: [
    {
      header: '@@ -1,8 +1,12 @@',
      oldStart: 1,
      oldLines: 8,
      newStart: 1,
      newLines: 12,
      lines: [
        { kind: 'context', oldLineNo: 1, newLineNo: 1, content: "import { memo } from 'react';" },
        { kind: 'deletion', oldLineNo: 2, newLineNo: null, content: "import { ROW_HEIGHT } from './constants';" },
        { kind: 'addition', oldLineNo: null, newLineNo: 2, content: "import { useVirtualizer } from '@tanstack/react-virtual';" },
        { kind: 'addition', oldLineNo: null, newLineNo: 3, content: "import { ROW_HEIGHT, OVERSCAN } from './constants';" },
        { kind: 'context', oldLineNo: 3, newLineNo: 4, content: "import { useGraphRows } from './store';" },
        { kind: 'context', oldLineNo: 4, newLineNo: 5, content: "import { GraphRow } from './GraphRow';" },
        { kind: 'context', oldLineNo: 5, newLineNo: 6, content: '' },
        { kind: 'deletion', oldLineNo: 6, newLineNo: null, content: 'const renderRow = (row: Row) => <GraphRow key={row.oid} row={row} />;' },
        { kind: 'addition', oldLineNo: null, newLineNo: 7, content: '/**' },
        { kind: 'addition', oldLineNo: null, newLineNo: 8, content: ' * Virtualized rows keep large graphs smooth for every export and import.' },
        { kind: 'addition', oldLineNo: null, newLineNo: 9, content: ' */' },
        { kind: 'addition', oldLineNo: null, newLineNo: 10, content: 'const renderRow = (item: VirtualItem, row: Row) => (' },
        { kind: 'addition', oldLineNo: null, newLineNo: 11, content: '  <GraphRow key={row.oid} row={row} start={item.start} />' },
        { kind: 'addition', oldLineNo: null, newLineNo: 12, content: ');' },
      ],
    },
    {
      header: '@@ -24,9 +25,12 @@ export function CommitGraph() {',
      oldStart: 24,
      oldLines: 9,
      newStart: 25,
      newLines: 12,
      lines: [
        { kind: 'context', oldLineNo: 24, newLineNo: 25, content: 'const rows = useGraphRows();' },
        { kind: 'deletion', oldLineNo: 25, newLineNo: null, content: 'const height = rows.length * ROW_HEIGHT;' },
        { kind: 'addition', oldLineNo: null, newLineNo: 26, content: 'const virtualizer = useVirtualizer({' },
        { kind: 'addition', oldLineNo: null, newLineNo: 27, content: '  count: rows.length,' },
        { kind: 'addition', oldLineNo: null, newLineNo: 28, content: '  estimateSize: () => ROW_HEIGHT,' },
        { kind: 'addition', oldLineNo: null, newLineNo: 29, content: '  overscan: OVERSCAN,' },
        { kind: 'addition', oldLineNo: null, newLineNo: 30, content: '});' },
        { kind: 'context', oldLineNo: 26, newLineNo: 31, content: 'return (' },
        { kind: 'deletion', oldLineNo: 27, newLineNo: null, content: '  <div style={{ height }}>' },
        { kind: 'deletion', oldLineNo: 28, newLineNo: null, content: '    {rows.map(renderRow)}' },
        { kind: 'addition', oldLineNo: null, newLineNo: 32, content: '  <div style={{ height: virtualizer.getTotalSize() }}>' },
        { kind: 'addition', oldLineNo: null, newLineNo: 33, content: '    {virtualizer.getVirtualItems().map((item) => renderRow(item, rows[item.index]))}' },
        { kind: 'context', oldLineNo: 29, newLineNo: 34, content: '  </div>' },
      ],
    },
    {
      header: '@@ -41,6 +47,10 @@ export function CommitGraph() {',
      oldStart: 41,
      oldLines: 6,
      newStart: 47,
      newLines: 10,
      lines: [
        { kind: 'context', oldLineNo: 41, newLineNo: 47, content: 'export function useGraphKeyboardNav(rows: Row[]) {' },
        { kind: 'context', oldLineNo: 42, newLineNo: 48, content: '  const select = useGraphStore((s) => s.select);' },
        { kind: 'deletion', oldLineNo: 43, newLineNo: null, content: "  useShortcut('ArrowDown', () => select(next()));" },
        { kind: 'addition', oldLineNo: null, newLineNo: 49, content: "  useShortcut('ArrowDown', () => select(clamp(next(), rows.length - 1)));" },
        { kind: 'addition', oldLineNo: null, newLineNo: 50, content: "  useShortcut('ArrowUp', () => select(clamp(prev(), 0)));" },
        { kind: 'addition', oldLineNo: null, newLineNo: 51, content: "  useShortcut('Home', () => select(0));" },
        { kind: 'addition', oldLineNo: null, newLineNo: 52, content: "  useShortcut('End', () => select(rows.length - 1));" },
        { kind: 'context', oldLineNo: 44, newLineNo: 53, content: '}' },
      ],
    },
  ],
};

function largeDiffRows(): FileDiff['hunks'][number]['lines'] {
  const rows: FileDiff['hunks'][number]['lines'] = [];
  let oldNo = 1;
  let newNo = 1;
  const hex = (n: number) => `#${((n * 48271) % 0xffffff).toString(16).padStart(6, '0')}`;
  const context = (n: number) =>
    rows.push({
      kind: 'context',
      oldLineNo: oldNo++,
      newLineNo: newNo++,
      content: `INSERT INTO palette (id, hex) VALUES (${n}, '${hex(n)}');`,
    });
  for (let n = 1; n <= 480; n += 1) context(n);
  rows.push({
    kind: 'deletion',
    oldLineNo: oldNo++,
    newLineNo: null,
    content: `INSERT INTO palette (id, hex) VALUES (481, '${hex(481)}');`,
  });
  rows.push({
    kind: 'deletion',
    oldLineNo: oldNo++,
    newLineNo: null,
    content: `INSERT INTO palette (id, hex) VALUES (482, '${hex(482)}');`,
  });
  rows.push({
    kind: 'addition',
    oldLineNo: null,
    newLineNo: newNo++,
    content: `INSERT INTO palette (id, hex, label) VALUES (481, '${hex(481)}', 'temple gold');`,
  });
  rows.push({
    kind: 'addition',
    oldLineNo: null,
    newLineNo: newNo++,
    content: `INSERT INTO palette (id, hex, label) VALUES (482, '${hex(482)}', 'ember dusk');`,
  });
  rows.push({
    kind: 'addition',
    oldLineNo: null,
    newLineNo: newNo++,
    content: `INSERT INTO palette (id, hex, label) VALUES (483, '${hex(483)}', 'lotus pink');`,
  });
  for (let n = 483; n <= 520; n += 1) context(n);
  return rows;
}

export const demoLargeFileDiff: FileDiff = {
  path: 'src/data/palette-seed.sql',
  oldPath: null,
  status: 'modified',
  isBinary: false,
  isImage: false,
  oldImage: null,
  newImage: null,
  additions: 3,
  deletions: 2,
  hunks: [
    {
      header: '@@ -1,520 +1,521 @@',
      oldStart: 1,
      oldLines: 520,
      newStart: 1,
      newLines: 521,
      lines: largeDiffRows(),
    },
  ],
};

export function demoFileDiffFor(path: string): FileDiff {
  if (path === demoLargeFileDiff.path) return demoLargeFileDiff;
  return { ...demoFileDiff, path };
}

export function demoCommitDiff(): FileDiff[] {
  return [demoFileDiff];
}

export function demoCommitFiles(): CommitFileInfo[] {
  const extra: CommitFileInfo[] = [
    { path: 'src/features/graph/GraphRow.tsx', oldPath: null, status: 'modified', isBinary: false, isImage: false, additions: 12, deletions: 4 },
    { path: 'src/features/graph/store.ts', oldPath: null, status: 'modified', isBinary: false, isImage: false, additions: 3, deletions: 1 },
    { path: 'docs/Architecture.md', oldPath: null, status: 'modified', isBinary: false, isImage: false, additions: 9, deletions: 0 },
    { path: 'tests/unit/graphLayout.test.ts', oldPath: null, status: 'new', isBinary: false, isImage: false, additions: 40, deletions: 0 },
  ];
  return [
    ...demoCommitDiff().map((diff) => ({
      path: diff.path,
      oldPath: diff.oldPath,
      status: diff.status,
      isBinary: diff.isBinary,
      isImage: diff.isImage,
      additions: diff.additions,
      deletions: diff.deletions,
    })),
    ...extra,
  ];
}

const demoLaneColorsConflict = `import type { Lane } from './types';
import { paletteFor } from './palette';

const FALLBACK = '#888888';

export function laneColor(lane: Lane, palette: string[]): string {
<<<<<<< HEAD
  if (palette.length === 0) return FALLBACK;
  return palette[lane.index % palette.length];
=======
  const index = lane.index % Math.max(palette.length, 1);
  return palette[index] ?? FALLBACK;
>>>>>>> feature/lane-colors
}

export function laneWidth(count: number): number {
  const base = 20;
<<<<<<< HEAD
  const min = 11;
  const max = 190;
  return Math.max(min, Math.min(base, Math.floor(max / Math.max(count, 1))));
=======
  return Math.max(11, Math.min(base, Math.floor(190 / Math.max(count, 1))));
>>>>>>> feature/lane-colors
}

export function laneLabel(lane: Lane): string {
<<<<<<< HEAD
  return \`lane \${lane.index + 1}\`;
=======
>>>>>>> feature/lane-colors
}

export const defaultPalette = paletteFor('dark');
`;

const DEMO_CONFLICT_FILES = new Map<string, string>();

let demoPickQueue: string[] = [];

export function demoCherryPickMany(oids: string[]): OpOutcome {
  if (oids.length < 2) return { status: 'ok', message: `Cherry-picked ${oids.length} commits (demo)` };
  demoPickQueue = oids.slice(1);
  demoRepo.state = 'cherrypick';
  DEMO_CONFLICT_FILES.clear();
  DEMO_CONFLICT_FILES.set('src/features/graph/drawGraph.ts', demoConflictContent);
  return { status: 'conflicts', message: `Cherry-picked 1 of ${oids.length} commits. Conflicts to resolve; ${oids.length - 2} more commits are waiting (demo)` };
}

export function demoCherryPickContinue(): OpOutcome {
  if (demoConflicts().length > 0) return { status: 'conflicts', message: 'Conflicts are still unresolved.' };
  const count = demoPickQueue.length;
  demoPickQueue = [];
  demoRepo.state = 'clean';
  return { status: 'ok', message: `Cherry-pick complete: resolved pick and ${Math.max(0, count - 1)} queued commits applied (demo)` };
}

export function demoCherryPickAbort(): void {
  demoPickQueue = [];
  demoRepo.state = 'clean';
  DEMO_CONFLICT_FILES.clear();
}

export function demoConflicts(): string[] {
  return [...DEMO_CONFLICT_FILES.keys()];
}

export function demoConflictFile(file: string): string {
  return DEMO_CONFLICT_FILES.get(file) ?? '';
}

const DEMO_PNG_1X1 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

export function demoConflictRead(file: string): ConflictFile {
  const lower = file.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|bmp|ico|svg|avif)$/.test(lower)) {
    return {
      path: file,
      content: '',
      hasMarkers: false,
      isImage: true,
      currentImage: DEMO_PNG_1X1,
      incomingImage: DEMO_PNG_1X1,
      baseImage: null,
    };
  }
  const content = DEMO_CONFLICT_FILES.get(file) ?? '';
  return {
    path: file,
    content,
    hasMarkers: content.includes('<<<<<<<'),
    isImage: false,
  };
}

export function resolveDemoConflict(file: string): void {
  DEMO_CONFLICT_FILES.delete(file);
}

export const demoConflictContent = `import { render } from './renderer';

export function drawGraph(rows: Row[]) {
<<<<<<< HEAD
  const palette = useThemePalette();
  return render(rows, { palette, animate: true });
=======
  const colors = legacyColors();
  return render(rows, { colors });
>>>>>>> feature/lane-colors
}
`;

DEMO_CONFLICT_FILES.set('src/features/graph/drawGraph.ts', demoConflictContent);
DEMO_CONFLICT_FILES.set('src/features/graph/laneColors.ts', demoLaneColorsConflict);

const demoPull = (
  number: number,
  title: string,
  branch: string,
  author: string,
  draft: boolean,
  fork: boolean,
) => ({
  number,
  title,
  html_url: `https://github.com/demo/gitmoire/pull/${number}`,
  state: 'open',
  draft,
  merged_at: null,
  created_at: '2026-08-18T09:00:00Z',
  updated_at: '2026-08-21T14:00:00Z',
  user: { login: author, avatar_url: null },
  head: {
    ref: branch,
    sha: ALL_COMMITS[7].oid,
    repo: { full_name: fork ? `${author}/gitmoire` : 'demo/gitmoire' },
  },
  base: { ref: 'main' },
});

const DEMO_PULLS: Array<[number, string, string, string, boolean, boolean]> = [
  [12, 'feat(diff): side-by-side word diff polish', 'feature/diff-viewer', 'dara', false, false],
  [11, 'fix(stash): apply race on fast repos', 'fix/stash-race', 'maly', true, false],
  [9, 'docs: translate first-launch guide', 'docs/khmer-guide', 'sokha', false, true],
];

const demoPulls = () =>
  DEMO_PULLS.map(([number, title, branch, author, draft, fork]) =>
    demoPull(number, title, branch, author, draft, fork),
  );

const demoPullBody =
  'A read-only preview of the demo pull request.\n\nConnect a real account to see the live description, checks and commits.';

const demoPullCommits = () =>
  [7, 5, 3].map((index) => {
    const commit = ALL_COMMITS[index];
    return {
      sha: commit.oid,
      commit: {
        message: `${commit.summary}\n\n${commit.body}`.trim(),
        author: {
          name: commit.author.name,
          date: new Date(commit.author.time * 1000).toISOString(),
        },
      },
      author: { login: 'demo-user', avatar_url: null },
    };
  });

const DEMO_ISSUES: Array<[number, string, string, string[]]> = [
  [31, 'Graph lanes overlap after a large octopus merge', 'dara', ['bug', 'graph']],
  [28, 'Support jumping to a commit by SHA prefix', 'maly', ['enhancement']],
];

const demoIssues = () =>
  DEMO_ISSUES.map(([number, title, author, labels]) => ({
    number,
    title,
    html_url: `https://github.com/demo/gitmoire/issues/${number}`,
    state: 'open',
    body: 'A read-only preview of a demo issue.\n\nConnect a real account to see the live description.',
    comments: number % 3,
    created_at: '2026-08-10T09:00:00Z',
    updated_at: '2026-08-20T14:00:00Z',
    user: { login: author, avatar_url: null },
    labels: labels.map((name) => ({ name })),
    assignees: [{ login: 'demo-user', avatar_url: null }],
  }));

const demoCheckRuns = () => [
  { name: 'build', status: 'completed', conclusion: 'success', details_url: 'https://ci.demo/build' },
  { name: 'lint', status: 'completed', conclusion: 'success', details_url: null },
  { name: 'test', status: 'in_progress', conclusion: null, details_url: null },
];

function demoReviewPatch(): string {
  return fileDiffToPatch(demoFileDiff);
}

function demoReviewFiles() {
  const patch = demoReviewPatch();
  return demoCommitFiles().map((file, index) => ({
    filename: file.path,
    previous_filename: file.oldPath,
    additions: file.additions,
    deletions: file.deletions,
    patch: index === 0 ? patch : undefined,
    status: file.status,
  }));
}

export function demoForgeResponse(request: HttpRequest): HttpResponse {
  const url = request.url;
  if (url.includes('/pulls/') && url.includes('/files')) {
    return { status: 200, body: JSON.stringify(demoReviewFiles()) };
  }
  if (url.includes('/pulls/') && url.endsWith('/reviews') && request.method === 'POST') {
    return {
      status: 200,
      body: JSON.stringify({ html_url: 'https://github.com/demo-user/gitmoire/pull/12#pullrequestreview-1' }),
    };
  }
  if (url.includes('/merge_requests/') && url.endsWith('/changes')) {
    return {
      status: 200,
      body: JSON.stringify({
        sha: demoPulls()[0].head.sha,
        diff_refs: { base_sha: 'base-demo', start_sha: 'start-demo', head_sha: demoPulls()[0].head.sha },
        changes: demoReviewFiles().map((file) => ({
          old_path: file.previous_filename ?? file.filename,
          new_path: file.filename,
          diff: file.patch,
        })),
      }),
    };
  }
  if (url.includes('/draft_notes/bulk_publish')) {
    return { status: 201, body: JSON.stringify({}) };
  }
  if (url.endsWith('/draft_notes')) {
    return { status: 201, body: JSON.stringify({ id: Date.now() }) };
  }
  if (url.includes('/pullrequests/') && url.endsWith('/diff')) {
    return { status: 200, body: demoReviewPatch() };
  }
  if (url.includes('/pullrequests/') && url.endsWith('/comments')) {
    return { status: 201, body: JSON.stringify({ id: Date.now() }) };
  }
  if (url.endsWith('/user') || url.includes('/user?')) {
    return {
      status: 200,
      body: JSON.stringify({ login: 'demo-user', name: 'Demo User', avatar_url: null }),
    };
  }
  if (request.method === 'POST' && url.includes('/pulls')) {
    const payload = JSON.parse(request.body ?? '{}') as { title?: string; head?: string; draft?: boolean };
    return {
      status: 201,
      body: JSON.stringify(
        demoPull(99, payload.title ?? 'New pull request', payload.head ?? 'feature/demo', 'demo-user', payload.draft === true, false),
      ),
    };
  }
  if (url.includes('/collaborators')) {
    return {
      status: 200,
      body: JSON.stringify([
        { login: 'sokha', name: 'Sokha Chan', avatar_url: null },
        { login: 'dara', name: 'Dara Kim', avatar_url: null },
        { login: 'maly', name: 'Maly Sok', avatar_url: null },
      ]),
    };
  }
  if (/\/issues\/\d+(\?|$)/.test(url)) {
    const number = Number(url.match(/\/issues\/(\d+)/)?.[1] ?? 0);
    return {
      status: 200,
      body: JSON.stringify(demoIssues().find((issue) => issue.number === number) ?? demoIssues()[0]),
    };
  }
  if (/\/issues(\?|$)/.test(url)) {
    return { status: 200, body: JSON.stringify(demoIssues()) };
  }
  if (/\/pulls\/\d+\/commits/.test(url)) {
    return { status: 200, body: JSON.stringify(demoPullCommits()) };
  }
  if (/\/pulls\/\d+(\?|$)/.test(url)) {
    const number = Number(url.match(/\/pulls\/(\d+)/)?.[1] ?? 0);
    const pull = demoPulls().find((candidate) => candidate.number === number) ?? demoPulls()[0];
    return {
      status: 200,
      body: JSON.stringify({ ...pull, body: demoPullBody, requested_reviewers: [{ login: 'maly' }] }),
    };
  }
  if (url.includes('/check-runs')) {
    return { status: 200, body: JSON.stringify({ check_runs: demoCheckRuns() }) };
  }
  if (url.includes('/pulls')) {
    return { status: 200, body: JSON.stringify(demoPulls()) };
  }
  if (url.includes('/user/repos')) {
    return {
      status: 200,
      body: JSON.stringify([
        {
          full_name: 'demo-user/gitmoire',
          clone_url: 'https://github.com/demo-user/gitmoire.git',
          description: 'Demo repository for browser mode',
          private: false,
          updated_at: '2026-01-01T00:00:00Z',
        },
        {
          full_name: 'demo-user/libfoo',
          clone_url: 'https://github.com/demo-user/libfoo.git',
          description: 'Sample library',
          private: true,
          updated_at: '2025-12-01T00:00:00Z',
        },
      ]),
    };
  }
  return { status: 200, body: JSON.stringify({ default_branch: 'main' }) };
}

export const demoCliAgents: CliAgentInfo[] = [
  { id: 'claude', label: 'Claude Code', path: '/usr/local/bin/claude', version: '2.0.0 (demo)' },
  { id: 'cursor', label: 'Cursor Agent', path: '/usr/local/bin/cursor-agent', version: '1.0.0 (demo)' },
  { id: 'vibe', label: 'Vibe CLI', path: '/usr/local/bin/vibe', version: '1.0.0 (demo)' },
];

export function demoCliRun(): CliRunResult {
  return {
    status: 0,
    stdout: 'feat: demo response — connect a real AI CLI in the desktop app',
    stderr: '',
    output: null,
  };
}

export function demoWorkdirUnits(): WorkUnitFile[] {
  return [
    {
      path: 'src/features/auth/session.ts',
      status: 'modified',
      splittable: true,
      units: [
        {
          file: 'src/features/auth/session.ts',
          id: 0,
          kind: 'hunk',
          header: '@@ -12,6 +12,7 @@ export function startSession()',
          preview: "-  const ttl = 60 * 60;\n+  const ttl = 60 * 15;\n",
        },
        {
          file: 'src/features/auth/session.ts',
          id: 1,
          kind: 'hunk',
          header: '@@ -48,6 +49,12 @@ export function refresh()',
          preview: '+export function revoke() {\n+  store.clear();\n+}\n',
        },
      ],
    },
    {
      path: 'src/features/auth/session.test.ts',
      status: 'modified',
      splittable: true,
      units: [
        {
          file: 'src/features/auth/session.test.ts',
          id: 0,
          kind: 'hunk',
          header: '@@ -30,6 +30,8 @@ describe("session")',
          preview: '+  it("expires after 15 minutes", () => {});\n',
        },
      ],
    },
    {
      path: 'docs/auth.md',
      status: 'added',
      splittable: false,
      units: [
        {
          file: 'docs/auth.md',
          id: 0,
          kind: 'whole',
          header: null,
          preview: '# Auth\n\nSessions now expire after 15 minutes.\n',
        },
      ],
    },
  ];
}

export function demoCommitBatch(commits: BatchCommit[]): CreatedCommit[] {
  return commits.map((commit, index) => ({
    oid: `demo-atomic-${index + 1}`.padEnd(40, '0'),
    message: commit.message,
    files: Array.from(new Set(commit.units.map((unit) => unit.file))),
  }));
}

export const demoEditors: EditorInfo[] = [
  { id: 'vscode', label: 'Visual Studio Code', path: '/usr/local/bin/code', launch: 'binary' },
  { id: 'zed', label: 'Zed', path: '/Applications/Zed.app', launch: 'app' },
];

export function demoBlame(file: string, rev: string | null): FileBlame {
  const lines = demoConflictContent.split('\n');
  const hunks: BlameHunk[] = [];
  let line = 1;
  let i = 0;
  while (line <= lines.length) {
    const commit = ALL_COMMITS[(i * 3) % 7];
    const count = Math.min(lines.length - line + 1, 2 + (i % 4));
    hunks.push({
      oid: commit.oid,
      shortOid: commit.shortOid,
      summary: commit.summary,
      authorName: commit.author.name,
      authorEmail: commit.author.email,
      time: commit.author.time,
      startLine: line,
      lineCount: count,
      committed: true,
    });
    line += count;
    i += 1;
  }
  if (!rev && hunks.length > 0) {
    const last = hunks[hunks.length - 1];
    hunks[hunks.length - 1] = {
      ...last,
      oid: '0'.repeat(40),
      shortOid: '0000000',
      summary: 'Uncommitted changes',
      authorName: 'Not committed yet',
      authorEmail: '',
      committed: false,
    };
  }
  return { path: file, rev, lines, hunks };
}

const inactiveBisect = (): BisectState => ({
  active: false,
  currentOid: null,
  goodOids: [],
  badOid: null,
  resultOid: null,
  stepsDone: 0,
  logTail: [],
});

let demoBisect: BisectState = inactiveBisect();

export function demoBisectState(): BisectState {
  return { ...demoBisect, goodOids: [...demoBisect.goodOids], logTail: [...demoBisect.logTail] };
}

export function demoBisectStart(bad: string, good: string): BisectState {
  const middle = ALL_COMMITS[Math.min(4, ALL_COMMITS.length - 1)].oid;
  demoBisect = {
    active: true,
    currentOid: middle,
    goodOids: [good],
    badOid: bad,
    resultOid: null,
    stepsDone: 1,
    logTail: [`git bisect start`, `git bisect bad ${bad}`, `git bisect good ${good}`],
  };
  return demoBisectState();
}

export function demoBisectMark(action: BisectMark, rev: string | null): BisectState {
  if (!demoBisect.active) return demoBisectState();
  const target = rev ?? demoBisect.currentOid ?? ALL_COMMITS[0].oid;
  const tail = [...demoBisect.logTail, `git bisect ${action}${rev ? ` ${rev}` : ''}`];
  if (action === 'good' && !demoBisect.goodOids.includes(target)) {
    demoBisect = { ...demoBisect, goodOids: [...demoBisect.goodOids, target] };
  }
  if (action === 'bad') demoBisect = { ...demoBisect, badOid: target };
  const stepsDone = demoBisect.stepsDone + 1;
  const converged = stepsDone >= 3 && action !== 'skip';
  demoBisect = {
    ...demoBisect,
    stepsDone,
    logTail: tail.slice(-20),
    currentOid: converged ? demoBisect.badOid : ALL_COMMITS[Math.min(stepsDone + 1, 7)].oid,
    resultOid: converged ? demoBisect.badOid : null,
  };
  return demoBisectState();
}

export function demoBisectReset(): BisectState {
  demoBisect = inactiveBisect();
  return demoBisectState();
}

const REFLOG_ACTIONS = [
  'commit',
  'commit (amend)',
  'checkout: moving from main to feature/lanes',
  'reset: moving to HEAD~1',
  'merge feature/lanes',
  'rebase finished',
  'pull --rebase',
  'checkout: moving from feature/lanes to main',
];

export function demoReflogList(
  refname: string | null,
  limit: number,
  skip: number,
): ReflogEntry[] {
  const resolved = refname && refname.length > 0 ? refname : 'HEAD';
  const entries: ReflogEntry[] = ALL_COMMITS.map((commit, i) => {
    const action = REFLOG_ACTIONS[i % REFLOG_ACTIONS.length];
    return {
      index: i,
      oldOid: commit.parents[0] ?? '0000000000000000000000000000000000000000',
      newOid: commit.oid,
      message: `${action}: ${commit.summary}`,
      committer: { ...commit.committer },
      time: commit.committer.time,
      reachable: i < 24,
      refname: resolved,
    };
  });
  return entries.slice(skip, skip + Math.max(1, limit));
}

export function demoReflogRestore(
  oid: string,
  mode: ReflogRestoreMode,
  branchName: string | null,
): ReflogRestoreResult {
  const short = oid.slice(0, 7);
  return {
    mode,
    oid,
    branch: mode === 'branch' ? (branchName && branchName.trim() ? branchName.trim() : `recovered/${short}`) : null,
  };
}

export function demoReflogPreview(oldOid: string, newOid: string): ReflogPreview {
  const index = ALL_COMMITS.findIndex((commit) => commit.oid === newOid);
  return {
    commits: ALL_COMMITS.slice(Math.max(0, index), Math.max(0, index) + 18),
    diffs: demoCommitDiff(),
    gained: oldOid === newOid ? 0 : 1,
    lost: 0,
  };
}

const demoSnapshots: DiscardSnapshot[] = [{
  id: 'demo-discard',
  time: ALL_COMMITS[0].committer.time,
  files: [demoCommitDiff()[0].path],
  isRestore: false,
}];

export function demoDiscardSnapshots(): DiscardSnapshot[] {
  return [...demoSnapshots];
}

export function demoDiscardSnapshotPreview(id: string): FileDiff[] {
  const snapshot = demoSnapshots.find((item) => item.id === id);
  return snapshot ? demoCommitDiff().filter((file) => snapshot.files.includes(file.path)) : [];
}

export function demoDiscardSnapshotRestore(id: string): void {
  const original = demoSnapshots.find((item) => item.id === id);
  if (original) demoSnapshots.unshift({
    ...original,
    id: `demo-restore-${demoSnapshots.length}`,
    time: Math.floor(Date.now() / 1000),
    isRestore: true,
  });
}
