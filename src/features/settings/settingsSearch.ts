export type SettingsSectionId =
  | 'appearance'
  | 'git'
  | 'incantations'
  | 'worktrees'
  | 'hooks'
  | 'actions'
  | 'accounts'
  | 'ai'
  | 'issues'
  | 'updates'
  | 'shortcuts';

export type SettingSearchHit = {
  id: string;
  section: SettingsSectionId;
  text: string;
};

export const SETTING_SEARCH_HITS: SettingSearchHit[] = [
  { id: 'theme', section: 'appearance', text: 'theme dark light omarchy glamour appearance' },
  { id: 'accent', section: 'appearance', text: 'accent color primary logo lock' },
  { id: 'graph-colors', section: 'appearance', text: 'graph lane colors preset commit graph' },
  { id: 'interface-font', section: 'appearance', text: 'interface font size typography ui font' },
  { id: 'terminal-font', section: 'appearance', text: 'terminal font xterm monospace' },
  {
    id: 'terminal-wallpaper',
    section: 'appearance',
    text: 'terminal wallpaper background image opacity blur dock repository',
  },
  {
    id: 'agent-terminal-wallpaper',
    section: 'appearance',
    text: 'agent terminal wallpaper agents background opacity blur copy from terminal clipboard',
  },
  { id: 'zoom-motion', section: 'appearance', text: 'zoom reduce motion animation startup' },
  { id: 'repo-logo', section: 'appearance', text: 'repository logo project icon' },
  { id: 'sidebar-elements', section: 'appearance', text: 'sidebar sections elements visibility branches' },
  { id: 'auto-fetch', section: 'git', text: 'auto fetch interval pull remote refresh' },
  { id: 'git-identity', section: 'git', text: 'git identity user name email author committer' },
  { id: 'profiles', section: 'git', text: 'identity profiles linked accounts' },
  { id: 'commit-prefix', section: 'incantations', text: 'commit prefix conventional commits emoji gitmoji' },
  { id: 'commit-style', section: 'incantations', text: 'commit message style ai tone' },
  { id: 'quick-commits', section: 'incantations', text: 'quick commits reusable saved summaries library apply' },
  { id: 'ssh', section: 'git', text: 'ssh key agent id_ed25519 authentication' },
  { id: 'credential-helper', section: 'git', text: 'credential helper git config' },
  { id: 'preferred-editor', section: 'git', text: 'external editor vscode cursor zed open' },
  { id: 'git-cli', section: 'git', text: 'gitmoire cli command line shell path' },
  { id: 'worktree-root', section: 'worktrees', text: 'worktree folder location default path' },
  { id: 'worktree-setup', section: 'worktrees', text: 'worktree setup script hook after create' },
  { id: 'hooks-run', section: 'hooks', text: 'run hooks on commit verify no-verify' },
  { id: 'hooks-list', section: 'hooks', text: 'hooks manager pre-commit pre-push list' },
  { id: 'custom-actions', section: 'actions', text: 'custom palette actions shell command runner' },
  { id: 'accounts', section: 'accounts', text: 'accounts github gitlab bitbucket token authentication wards' },
  { id: 'ai-provider', section: 'ai', text: 'ai assistant provider openai anthropic ollama model' },
  { id: 'ai-style', section: 'ai', text: 'ai commit style review atomic instructions' },
  { id: 'agents', section: 'ai', text: 'agents cli codex claude gemini cursor' },
  { id: 'linear', section: 'issues', text: 'linear api key issue project worktree' },
  { id: 'github-issues', section: 'issues', text: 'github gitlab bitbucket issues assigned assignee show visibility' },
  { id: 'updates', section: 'updates', text: 'updates release check automatic download' },
  { id: 'shortcuts', section: 'shortcuts', text: 'keyboard shortcuts keymap hotkeys bindings' },
];

export function filterSettingHits(query: string, hits: SettingSearchHit[] = SETTING_SEARCH_HITS): SettingSearchHit[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return hits;
  return hits.filter((hit) => {
    const haystack = `${hit.text} ${hit.section}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
