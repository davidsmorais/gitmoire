import { isMac, modKey } from './utils';

/**
 * Every keyboard binding in the app, declared once. Components bind handlers by
 * id through `useShortcuts`; Settings → Keyboard shortcuts and the `?` overlay render
 * from this list, so a key can't exist without showing up in the reference.
 *
 * `scope` is where the binding is live: `app` everywhere, `home` on the welcome
 * page, `repo` in a repository window, `graph` while the graph is on screen,
 * `diff` while a diff is open (repo single-letter keys are suspended then), and
 * `agents` on the agents screen. A binding that is live on more than one screen
 * lists every scope it belongs to.
 * `reference` entries are handled by a component's own onKeyDown and are
 * listed for discoverability only.
 */
export type KeyScope = 'app' | 'home' | 'repo' | 'graph' | 'diff' | 'palette' | 'agents';

export type KeyGroup = 'General' | 'Panels' | 'Git' | 'Graph' | 'Diff' | 'Home';

export interface KeyBinding {
  readonly id: string;
  readonly keys: readonly string[];
  readonly label: string;
  readonly scope: KeyScope | readonly KeyScope[];
  readonly group: KeyGroup;
  /** Compact caps for bindings with many keys (repository 1–9). */
  readonly display?: readonly string[];
  readonly reference?: boolean;
}

export const KEYMAP = [
  { id: 'app.keymap', keys: ['?'], label: 'Keyboard shortcuts', scope: 'app', group: 'General' },
  { id: 'app.zoomIn', keys: ['mod+=', 'mod+shift+='], label: 'Zoom in', scope: 'app', group: 'General' },
  { id: 'app.zoomOut', keys: ['mod+-'], label: 'Zoom out', scope: 'app', group: 'General' },
  { id: 'app.zoomReset', keys: ['mod+0'], label: 'Reset zoom', scope: 'app', group: 'General' },
  { id: 'app.quit', keys: ['mod+q'], label: 'Quit gitmoire', scope: 'app', group: 'General' },
  { id: 'app.reopenClosedTab', keys: ['ctrl+shift+t'], label: 'Reopen last closed tab', scope: 'app', group: 'General' },

  { id: 'home.back', keys: ['escape'], label: 'Back to the last repository', scope: 'home', group: 'Home' },
  {
    id: 'home.navigate',
    keys: ['arrowup', 'arrowdown', 'enter'],
    label: 'Choose and open a repository (search box)',
    scope: 'home',
    group: 'Home',
    reference: true,
  },

  {
    id: 'repo.palette',
    keys: ['mod+p', 'mod+k'],
    display: ['mod', 'K'],
    label: 'Command palette',
    scope: ['repo', 'agents'],
    group: 'General',
  },
  { id: 'repo.openFile', keys: ['ctrl+shift+p'], label: 'Open file', scope: 'repo', group: 'General' },
  { id: 'palette.fileMode', keys: ['@'], label: 'Open file from palette', scope: 'palette', group: 'General', reference: true },
  { id: 'repo.openRepo', keys: ['mod+o'], label: 'Open a repository', scope: 'repo', group: 'General' },
  {
    id: 'repo.switchRepo',
    keys: Array.from({ length: 9 }, (_, i) => `mod+${i + 1}`),
    display: ['mod', '1…9'],
    label: 'Switch to open repository 1–9',
    scope: 'repo',
    group: 'General',
  },
  {
    id: 'repo.prevRepo',
    keys: ['mod+shift+[', 'mod+shift+{'],
    display: ['mod', '⇧', '['],
    label: 'Previous open repository',
    scope: 'repo',
    group: 'General',
  },
  {
    id: 'repo.nextRepo',
    keys: ['mod+shift+]', 'mod+shift+}'],
    display: ['mod', '⇧', ']'],
    label: 'Next open repository',
    scope: 'repo',
    group: 'General',
  },
  { id: 'repo.settings', keys: ['mod+,'], label: 'Settings', scope: 'repo', group: 'General' },
  { id: 'repo.refresh', keys: ['mod+r'], label: 'Refresh repository', scope: 'repo', group: 'General' },
  { id: 'repo.undo', keys: ['mod+z'], label: 'Undo operation', scope: 'repo', group: 'General' },
  { id: 'repo.redo', keys: ['mod+shift+z'], label: 'Redo operation', scope: 'repo', group: 'General' },
  { id: 'repo.commit', keys: ['mod+enter'], label: 'Commit staged changes', scope: 'repo', group: 'General' },
  { id: 'repo.save', keys: ['mod+s'], label: 'Save (file editor)', scope: 'repo', group: 'General' },
  { id: 'repo.close', keys: ['mod+w'], label: 'Close tab, or the repository tab when no files are open', scope: 'repo', group: 'General' },
  { id: 'repo.escape', keys: ['escape'], label: 'Cancel reset, close the open commit, or close the open tab', scope: 'repo', group: 'General' },

  { id: 'repo.toggleTerminal', keys: ['mod+`'], label: 'Toggle terminal', scope: 'repo', group: 'Panels' },
  { id: 'repo.toggleSidebar', keys: ['mod+b'], label: 'Toggle sidebar', scope: 'repo', group: 'Panels' },
  { id: 'agents.toggleSidebar', keys: ['mod+b'], label: 'Toggle sidebar', scope: 'agents', group: 'Panels' },
  { id: 'repo.toggleInspector', keys: ['mod+shift+b'], label: 'Toggle right sidebar', scope: 'repo', group: 'Panels' },
  { id: 'repo.toggleExplorer', keys: ['mod+shift+e'], label: 'Toggle file explorer', scope: 'repo', group: 'Panels' },
  { id: 'repo.prevTab', keys: ['mod+shift+tab'], label: 'Previous tab', scope: 'repo', group: 'Panels' },
  { id: 'repo.nextTab', keys: ['mod+tab'], label: 'Next tab', scope: 'repo', group: 'Panels' },
  { id: 'terminal.copy', keys: ['ctrl+shift+c'], label: 'Copy terminal selection', scope: 'repo', group: 'Panels', reference: true },
  { id: 'terminal.paste', keys: ['ctrl+shift+v'], label: 'Paste into terminal', scope: 'repo', group: 'Panels', reference: true },
  { id: 'terminal.split', keys: ['ctrl+shift+d'], label: 'Split terminal', scope: ['repo', 'agents'], group: 'Panels' },
  { id: 'terminal.closePane', keys: ['ctrl+shift+w'], label: 'Close active terminal pane', scope: ['repo', 'agents'], group: 'Panels' },
  { id: 'terminal.prevPane', keys: ['ctrl+['], label: 'Previous terminal pane', scope: 'repo', group: 'Panels' },
  { id: 'terminal.nextPane', keys: ['ctrl+]'], label: 'Next terminal pane', scope: 'repo', group: 'Panels' },
  {
    id: 'agent.togglePane',
    keys: ['alt+a'],
    label: 'Switch between the graph and the agents view',
    scope: 'app',
    group: 'Panels',
  },
  { id: 'agent.nextTab', keys: ['alt+arrowright', 'ctrl+pagedown', 'ctrl+tab'], label: 'Next agent tab', scope: 'agents', group: 'Panels' },
  { id: 'agent.prevTab', keys: ['alt+arrowleft', 'ctrl+pageup', 'ctrl+shift+tab'], label: 'Previous agent tab', scope: 'agents', group: 'Panels' },
  {
    id: 'agents.prevRepo',
    keys: ['ctrl+shift+arrowup'],
    label: 'Previous repository in the sidebar',
    scope: 'agents',
    group: 'Panels',
  },
  {
    id: 'agents.nextRepo',
    keys: ['ctrl+shift+arrowdown'],
    label: 'Next repository in the sidebar',
    scope: 'agents',
    group: 'Panels',
  },
  {
    id: 'agents.jumpRepo',
    keys: ['ctrl+1', 'ctrl+2', 'ctrl+3', 'ctrl+4', 'ctrl+5', 'ctrl+6', 'ctrl+7', 'ctrl+8', 'ctrl+9'],
    display: ['ctrl', '1…9'],
    label: 'Focus repository 1–9 in the sidebar',
    scope: 'agents',
    group: 'Panels',
  },
  {
    id: 'agent.tabNumber',
    keys: ['alt+1', 'alt+2', 'alt+3', 'alt+4', 'alt+5', 'alt+6', 'alt+7', 'alt+8', 'alt+9'],
    display: ['Alt', '1…9'],
    label: 'Switch to agent tab 1–9',
    scope: 'agents',
    group: 'Panels',
  },
  { id: 'agent.closeTab', keys: ['ctrl+w'], label: 'Close active agent tab', scope: 'agents', group: 'Panels' },
  { id: 'agents.newTab', keys: ['ctrl+t'], label: 'New tab page', scope: 'agents', group: 'Panels' },
  { id: 'agents.newTerminal', keys: ['ctrl+`'], label: 'New terminal tab', scope: 'agents', group: 'Panels' },
  {
    id: 'agents.newAgent',
    keys: ['alt+t'],
    label: 'New agent session',
    scope: ['repo', 'agents'],
    group: 'Panels',
  },
  {
    id: 'agents.orchestrator',
    keys: ['alt+o'],
    label: 'Plan with the orchestrator',
    scope: ['repo', 'agents'],
    group: 'Panels',
  },

  { id: 'git.fetch', keys: ['f'], label: 'Fetch all remotes', scope: 'repo', group: 'Git' },
  { id: 'git.pull', keys: ['l'], label: 'Pull from upstream', scope: 'repo', group: 'Git' },
  { id: 'git.push', keys: ['ctrl+p'], label: 'Push to upstream', scope: 'repo', group: 'Git' },
  { id: 'git.forcePush', keys: ['shift+p'], label: 'Force push to upstream', scope: 'repo', group: 'Git' },
  { id: 'git.pushTags', keys: ['shift+t', 'ctrl+t'], label: 'Push with tags', scope: 'repo', group: 'Git' },
  { id: 'git.stageAll', keys: ['ctrl+a'], label: 'Stage all changes', scope: 'repo', group: 'Git' },
  { id: 'git.discard', keys: ['d'], label: 'Discard unstaged changes', scope: 'repo', group: 'Git' },
  { id: 'git.commitBox', keys: ['c'], label: 'Focus the commit message box', scope: 'repo', group: 'Git' },
  { id: 'git.atomicCommits', keys: ['mod+shift+a'], label: 'Split changes into atomic commits with AI', scope: 'repo', group: 'Git' },
  {
    id: 'repo.quickCommits',
    keys: ['alt+p'],
    label: 'Quick commits',
    scope: ['repo', 'agents'],
    group: 'Git',
  },
  { id: 'git.amend', keys: ['e'], label: 'Toggle amend', scope: 'repo', group: 'Git' },
  { id: 'git.abortOperation', keys: ['ctrl+c'], label: 'Abort merge, rebase, or amend', scope: 'repo', group: 'Git' },
  { id: 'git.yoloAmend', keys: ['y'], label: 'Amend HEAD, skipping hooks', scope: 'repo', group: 'Git' },
  { id: 'git.reset', keys: ['r'], label: 'Reset to a commit picked on the graph', scope: 'repo', group: 'Git' },
  {
    id: 'git.resetHard',
    keys: ['r>h'],
    display: ['R', '›', 'H'],
    label: 'Hard reset from a commit or branch context menu (R then H)',
    scope: 'graph',
    group: 'Git',
    reference: true,
  },
  {
    id: 'git.resetSoft',
    keys: ['r>s'],
    display: ['R', '›', 'S'],
    label: 'Soft reset from a commit or branch context menu (R then S)',
    scope: 'graph',
    group: 'Git',
    reference: true,
  },
  {
    id: 'git.resetMixed',
    keys: ['r>m'],
    display: ['R', '›', 'M'],
    label: 'Mixed reset from a commit or branch context menu (R then M)',
    scope: 'graph',
    group: 'Git',
    reference: true,
  },
  { id: 'git.mergeIntoCurrent', keys: ['m'], label: 'Merge another branch into the current one', scope: 'repo', group: 'Git' },
  { id: 'git.mergeIntoTarget', keys: ['i'], label: 'Merge the current branch into another', scope: 'repo', group: 'Git' },
  { id: 'git.branch', keys: ['b'], label: 'Create branch', scope: 'repo', group: 'Git' },
  { id: 'git.worktree', keys: ['w'], label: 'New worktree', scope: 'repo', group: 'Git' },
  { id: 'git.worktrees', keys: ['shift+w', 'mod+shift+w'], label: 'Manage worktrees', scope: 'repo', group: 'Git' },
  { id: 'git.tag', keys: ['t'], label: 'Create tag', scope: 'repo', group: 'Git' },
  { id: 'git.home', keys: ['h'], label: 'Go home', scope: 'repo', group: 'Git' },

  { id: 'graph.next', keys: ['arrowdown'], label: 'Next commit', scope: 'graph', group: 'Graph' },
  { id: 'graph.prev', keys: ['arrowup'], label: 'Previous commit', scope: 'graph', group: 'Graph' },
  { id: 'graph.first', keys: ['home'], label: 'First commit', scope: 'graph', group: 'Graph' },
  { id: 'graph.last', keys: ['end'], label: 'Last commit', scope: 'graph', group: 'Graph' },
  { id: 'graph.openFiles', keys: ['arrowright'], label: 'Open the commit’s files', scope: 'graph', group: 'Graph' },
  {
    id: 'graph.backToGraph',
    keys: ['arrowleft'],
    label: 'Back to the graph (file list)',
    scope: 'graph',
    group: 'Graph',
    reference: true,
  },
  {
    id: 'graph.fileListMove',
    keys: ['arrowup', 'arrowdown'],
    label: 'Previous / next file (file list)',
    scope: 'graph',
    group: 'Graph',
    reference: true,
  },
  { id: 'graph.search', keys: ['mod+f'], label: 'Search commits', scope: 'graph', group: 'Graph' },

  { id: 'diff.prevFile', keys: ['['], label: 'Previous file', scope: 'diff', group: 'Diff' },
  { id: 'diff.nextFile', keys: [']'], label: 'Next file', scope: 'diff', group: 'Diff' },
  { id: 'diff.openFile', keys: ['e'], label: 'Open the current file in the editor', scope: 'diff', group: 'Diff' },
  { id: 'diff.prevChange', keys: ['p'], label: 'Previous change', scope: 'diff', group: 'Diff' },
  { id: 'diff.nextChange', keys: ['n', 'arrowright'], label: 'Next change', scope: 'diff', group: 'Diff' },
  { id: 'diff.find', keys: ['mod+f'], label: 'Find in diff', scope: 'diff', group: 'Diff' },
  { id: 'editor.find', keys: ['mod+f'], label: 'Find in file', scope: 'repo', group: 'Diff', reference: true },
  { id: 'diff.findPrev', keys: ['shift+enter'], label: 'Previous match', scope: 'diff', group: 'Diff', reference: true },
  { id: 'diff.selectSide', keys: ['mod+a', 'mod+c'], label: 'Select / copy diff side', scope: 'diff', group: 'Diff', reference: true },
  { id: 'diff.close', keys: ['escape'], label: 'Close diff view', scope: 'diff', group: 'Diff', reference: true },
] as const satisfies readonly KeyBinding[];

export type KeyId = (typeof KEYMAP)[number]['id'];

const BY_ID = new Map<string, KeyBinding>(KEYMAP.map((b) => [b.id, b]));

export function binding(id: KeyId): KeyBinding {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`Unknown key binding: ${id}`);
  return found;
}

const NAMED: Record<string, string> = {
  enter: '⏎',
  escape: 'Esc',
  arrowup: '↑',
  arrowdown: '↓',
  arrowleft: '←',
  arrowright: '→',
  home: 'Home',
  end: 'End',
  tab: 'Tab',
};

/** Key caps for one combo, e.g. `mod+shift+z` → ['⌘', '⇧', 'Z']. */
export function formatCombo(combo: string): string[] {
  const parts = combo.split('+');
  const key = parts.pop() || '+';
  const caps = parts.map((mod) => {
    if (mod === 'mod') return modKey();
    if (mod === 'shift') return '⇧';
    if (mod === 'alt') return isMac ? '⌥' : 'Alt';
    if (mod === 'ctrl') return isMac ? '⌃' : 'Ctrl';
    return mod;
  });
  caps.push(NAMED[key] ?? (key.length === 1 ? key.toUpperCase() : key));
  return caps;
}

/** Key caps per alternative combo; `display` wins when set. */
export function bindingCaps(b: KeyBinding): string[][] {
  if (b.display) {
    return [
      b.display.map((cap) => {
        if (cap === 'mod') return modKey();
        if (cap === 'ctrl') return isMac ? '⌃' : 'Ctrl';
        return cap;
      }),
    ];
  }
  return b.keys.map(formatCombo);
}

/** Scopes live at the same time, used by the overlay and the collision test. */
export const COEXISTING_SCOPES: readonly (readonly KeyScope[])[] = [
  ['app', 'home'],
  ['app', 'repo', 'graph'],
  ['app', 'agents'],
  // Repo single-letter keys are suspended while a diff is open, so only the
  // modifier bindings share the stage with diff keys.
  ['app', 'diff'],
];

export const GROUP_ORDER: readonly KeyGroup[] = ['General', 'Home', 'Panels', 'Git', 'Graph', 'Diff'];

export function bindingsFor(scopes: readonly KeyScope[]): KeyBinding[] {
  return KEYMAP.filter((b) => bindingScopes(b).some((scope) => scopes.includes(scope)));
}

export function bindingScopes(b: KeyBinding): readonly KeyScope[] {
  return typeof b.scope === 'string' ? [b.scope] : b.scope;
}
