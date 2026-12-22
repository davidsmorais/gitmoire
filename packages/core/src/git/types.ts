
export interface RepositoryInfo {
  path: string;
  name: string;
  headBranch: string | null;
  headOid: string | null;
  isDetached: boolean;
  isBare: boolean;
  state: RepoState;
  squashPending: boolean;
  isWorktree: boolean;
  mainPath: string | null;
}

export interface WorktreeInfo {
  name: string;
  displayName: string;
  path: string;
  branch: string | null;
  headOid: string | null;
  isMain: boolean;
  isCurrent: boolean;
  isLocked: boolean;
  isDetached: boolean;
  isMissing: boolean;
  isDirty: boolean | null;
  changedFileCount: number | null;
  isMerged: boolean;
}

export interface WorktreeAddRequest {
  directory: string;
  branch: string;
  createBranch: boolean;
  base?: string | null;
}

export type RepoState =
  | 'clean'
  | 'merge'
  | 'rebase'
  | 'cherrypick'
  | 'revert'
  | 'bisect';

export interface RecentRepository {
  path: string;
  name: string;
  lastOpenedAt: number;
  openCount?: number;
  terminalCount?: number;
}

export interface Signature {
  name: string;
  email: string;
  time: number;
}

export interface CommitInfo {
  oid: string;
  shortOid: string;
  summary: string;
  body: string;
  author: Signature;
  committer: Signature;
  parents: string[];
  refs: RefInfo[];
  isHead: boolean;
  onRemote: boolean;
  hasSignature: boolean;
}

export type CommitSignatureStatusKind = 'unsigned' | 'signed' | 'verified' | 'invalid' | 'unknown';

export interface CommitSignatureStatus {
  status: CommitSignatureStatusKind;
}

export type RefKind = 'localBranch' | 'remoteBranch' | 'tag' | 'head' | 'stash';

export interface RefInfo {
  kind: RefKind;
  name: string;
  shorthand: string;
}

export interface BranchInfo {
  name: string;
  isHead: boolean;
  isRemote: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
  targetOid: string;
  lastCommitTime: number;
}

export interface BranchDetail {
  name: string;
  ahead: number;
  behind: number;
  lastCommitTime: number;
}

export interface TagInfo {
  name: string;
  targetOid: string;
  message: string | null;
  isAnnotated: boolean;
}

export interface StashInfo {
  index: number;
  message: string;
  oid: string;
}

export interface HookInfo {
  name: string;
  path: string;
  exists: boolean;
  enabled: boolean;
  executable: boolean;
  source: 'gitdir' | 'hooksPath';
  size: number;
}

export interface RemoteInfo {
  name: string;
  url: string;
}

export interface SubmoduleInfo {
  name: string;
  path: string;
  url: string | null;
  headOid: string | null;
}

export type FileStatusKind =
  | 'new'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'typechange'
  | 'conflicted'
  | 'untracked';

export interface FileStatus {
  path: string;
  origPath: string | null;
  staged: FileStatusKind | null;
  unstaged: FileStatusKind | null;
}

export interface LfsSnapshot {
  detected: boolean;
  available: boolean;
  version: string | null;
  paths: string[];
}

export interface StatusSummary {
  files: FileStatus[];
  branch: string | null;
  ahead: number;
  behind: number;
}

export type WorkingStatKind = 'new' | 'modified' | 'deleted' | 'renamed';

export interface WorkingStatFile {
  path: string;
  oldPath: string | null;
  status: WorkingStatKind;
  staged: boolean;
  unstaged: boolean;
  additions: number;
  deletions: number;
  isBinary: boolean;
}

export interface WorkingStat {
  files: WorkingStatFile[];
  additions: number;
  deletions: number;
}

export type DiffLineKind = 'context' | 'addition' | 'deletion';

export interface DiffLine {
  kind: DiffLineKind;
  oldLineNo: number | null;
  newLineNo: number | null;
  content: string;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  oldPath: string | null;
  status: 'new' | 'modified' | 'deleted' | 'renamed';
  hunks: DiffHunk[];
  isBinary: boolean;
  isImage: boolean;
  oldImage: string | null;
  newImage: string | null;
  additions: number;
  deletions: number;
  truncated?: boolean;
}

export interface CommitFileInfo {
  path: string;
  oldPath: string | null;
  status: 'new' | 'modified' | 'deleted' | 'renamed';
  isBinary: boolean;
  isImage: boolean;
  additions: number;
  deletions: number;
  sourceOid?: string;
}

export interface ConflictFile {
  path: string;
  content: string;
  hasMarkers: boolean;
  isImage: boolean;
  currentImage?: string | null;
  incomingImage?: string | null;
  baseImage?: string | null;
  baseContent?: string | null;
  baseUnavailable?: boolean;
  baseUnavailableReason?: string | null;
}

export interface HistoryQuery {
  skip: number;
  limit: number;
  search?: string;
  author?: string;
  branch?: string;
}

export interface HistoryPage {
  commits: CommitInfo[];
  hasMore: boolean;
  total: number | null;
}

export interface HistoryPosition {
  index: number;
  oid: string;
}

export interface HistorySearchQuery {
  search: string;
  author?: string;
  branch?: string;
  path?: string;
  content?: string;
  contentRegex?: boolean;
  since?: number;
  until?: number;
  seq?: number;
}

export interface HistorySearch {
  matches: HistoryPosition[];
  truncated: boolean;
}

export type RebaseTodoAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'drop' | 'edit';

export interface RebaseTodoEntry {
  oid: string;
  action: RebaseTodoAction;
  message?: string;
}

export interface InteractiveRebaseState {
  baseOid: string;
  startOid: string;
  headRef?: string | null;
  parentOid: string;
  remaining: RebaseTodoEntry[];
  builtAny: boolean;
}

export interface BlameHunk {
  oid: string;
  shortOid: string;
  summary: string;
  authorName: string;
  authorEmail: string;
  time: number;
  startLine: number;
  lineCount: number;
  committed: boolean;
}

export interface FileBlame {
  path: string;
  rev: string | null;
  lines: string[];
  hunks: BlameHunk[];
}

export interface ProjectDirectory {
  id: string;
  path: string;
  name: string;
}

export interface DiscoveredRepo {
  path: string;
  name: string;
  directoryId: string;
  directoryPath: string;
}

export type RepoLogoSource = 'file' | 'repo' | 'gitmoire' | 'icon';

export interface RepoLogo {
  repoPath: string;
  dataUrl: string;
  source: RepoLogoSource;
  sourcePath: string;
}

export interface InstalledHerdrLayout {
  source: string;
  url?: string | null;
  clonePath: string;
  commit: string;
  sourceLayoutName: string;
  layoutName: string;
  mods: string[];
  keysSections: string[];
  statusline?: string | null;
  installedAt: number;
  checkFailed: boolean;
}

export interface ProjectsState {
  directories: ProjectDirectory[];
  logos: RepoLogo[];
  herdrLayouts?: InstalledHerdrLayout[];
}

export type WorkUnitKind = 'hunk' | 'whole';

export interface WorkUnit {
  file: string;
  id: number;
  kind: WorkUnitKind;
  header: string | null;
  preview: string;
}

export type WorkUnitStatus = 'modified' | 'added' | 'deleted' | 'renamed' | 'copied' | 'typechange';

export interface WorkUnitFile {
  path: string;
  status: WorkUnitStatus;
  splittable: boolean;
  units: WorkUnit[];
}

export interface UnitRef {
  file: string;
  id: number;
}

export interface BatchCommit {
  message: string;
  units: UnitRef[];
}

export interface CreatedCommit {
  oid: string;
  message: string;
  files: string[];
}

export type BisectMark = 'good' | 'bad' | 'skip';

export interface BisectState {
  active: boolean;
  currentOid: string | null;
  goodOids: string[];
  badOid: string | null;
  resultOid: string | null;
  stepsDone: number;
  logTail: string[];
}

export interface ReflogEntry {
  index: number;
  oldOid: string;
  newOid: string;
  message: string;
  committer: Signature;
  time: number;
  reachable: boolean;
  refname: string;
}

export type ReflogRestoreMode = 'branch' | 'checkout' | 'reset-hard';

export interface ReflogRestoreResult {
  mode: string;
  oid: string;
  branch: string | null;
}

export interface PatchFile {
  path: string;
  additions: number | null;
  deletions: number | null;
}

export interface PatchSummary {
  files: PatchFile[];
  additions: number;
  deletions: number;
}

export interface CompareResult {
  baseOid: string;
  headOid: string;
  mergeBase: string | null;
  ahead: CommitInfo[];
  behind: CommitInfo[];
  aheadCount: number;
  behindCount: number;
  files: CommitFileInfo[];
}

export interface DirEntryInfo {
  name: string;
  isDir: boolean;
}

export interface DirListing {
  entries: DirEntryInfo[];
  truncated: boolean;
}
