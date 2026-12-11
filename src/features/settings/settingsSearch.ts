import type { SettingsScope } from './settingsScope';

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
  scope: SettingsScope;
  text: string;
};

export const SETTING_SEARCH_HITS: SettingSearchHit[] = [
  { id: 'theme', section: 'appearance', scope: 'global', text: 'theme dark light omarchy glamour appearance' },
  {
    id: 'omarchy-wallpaper',
    section: 'appearance',
    scope: 'global',
    text: 'omarchy wallpaper mirror terminal background blur checkbox',
  },
  { id: 'accent', section: 'appearance', scope: 'global', text: 'accent color primary logo lock' },
  { id: 'graph-colors', section: 'appearance', scope: 'global', text: 'graph lane colors preset commit graph' },
  { id: 'interface-font', section: 'appearance', scope: 'global', text: 'interface font size typography ui font' },
  { id: 'terminal-font', section: 'appearance', scope: 'global', text: 'terminal font xterm monospace' },
  {
    id: 'terminal-wallpaper',
    section: 'appearance',
    scope: 'global',
    text: 'terminal wallpaper background image opacity blur dock repository',
  },
  {
    id: 'agent-terminal-wallpaper',
    section: 'appearance',
    scope: 'global',
    text: 'agent terminal wallpaper agents background opacity blur copy from terminal clipboard',
  },
  { id: 'zoom-motion', section: 'appearance', scope: 'global', text: 'zoom reduce motion animation startup' },
  { id: 'repo-logo', section: 'appearance', scope: 'repository', text: 'repository logo project icon' },
  { id: 'sidebar-elements', section: 'appearance', scope: 'global', text: 'sidebar sections elements visibility branches' },
  { id: 'auto-fetch', section: 'git', scope: 'global', text: 'auto fetch interval pull remote refresh' },
  {
    id: 'warnings',
    section: 'git',
    scope: 'global',
    text: 'warnings confirm confirmation dialogs delete branch hard reset force push worktree stash discard do not show again',
  },
  { id: 'git-identity', section: 'git', scope: 'repository', text: 'git identity user name email author committer' },
  { id: 'profiles', section: 'git', scope: 'global', text: 'identity profiles linked accounts' },
  { id: 'commit-prefix', section: 'incantations', scope: 'global', text: 'commit prefix conventional commits emoji gitmoji default template' },
  {
    id: 'commit-prefix-repo',
    section: 'incantations',
    scope: 'repository',
    text: 'commit prefix override repository customize template lists',
  },
  { id: 'commit-style', section: 'incantations', scope: 'global', text: 'commit message style ai tone preset' },
  {
    id: 'commit-style-repo',
    section: 'incantations',
    scope: 'repository',
    text: 'branch prefix rules repository override commit style',
  },
  { id: 'quick-commits', section: 'incantations', scope: 'global', text: 'quick commits reusable saved summaries library apply global' },
  {
    id: 'quick-commits-repo',
    section: 'incantations',
    scope: 'repository',
    text: 'quick commits repository scoped saved summaries',
  },
  { id: 'ssh', section: 'git', scope: 'global', text: 'ssh key agent id_ed25519 authentication' },
  { id: 'credential-helper', section: 'git', scope: 'global', text: 'credential helper git config' },
  { id: 'preferred-editor', section: 'git', scope: 'global', text: 'external editor vscode cursor zed open' },
  { id: 'git-cli', section: 'git', scope: 'global', text: 'gitmoire cli command line shell path' },
  { id: 'worktree-root', section: 'worktrees', scope: 'global', text: 'worktree folder location default path' },
  { id: 'worktree-setup', section: 'worktrees', scope: 'global', text: 'worktree setup script hook after create' },
  {
    id: 'worktree-setup-repo',
    section: 'worktrees',
    scope: 'repository',
    text: 'worktree setup script override repository',
  },
  { id: 'hooks-run', section: 'hooks', scope: 'repository', text: 'run hooks on commit verify no-verify' },
  { id: 'hooks-list', section: 'hooks', scope: 'repository', text: 'hooks manager pre-commit pre-push list' },
  { id: 'custom-actions', section: 'actions', scope: 'global', text: 'custom palette actions shell command runner' },
  { id: 'accounts', section: 'accounts', scope: 'global', text: 'accounts github gitlab bitbucket token authentication wards' },
  { id: 'ai-provider', section: 'ai', scope: 'global', text: 'ai assistant provider openai anthropic ollama model' },
  { id: 'ai-style', section: 'ai', scope: 'global', text: 'ai commit style review atomic instructions' },
  { id: 'review-presets', section: 'ai', scope: 'global', text: 'agent review presets security performance nitpicks review prompt' },
  { id: 'agents', section: 'ai', scope: 'global', text: 'agents cli codex claude gemini cursor' },
  { id: 'herdr-layouts', section: 'ai', scope: 'global', text: 'herdr layouts gallery github windows mods install switch remove update add layout' },
  { id: 'linear', section: 'issues', scope: 'repository', text: 'linear api key issue project mapping worktree' },
  { id: 'github-issues', section: 'issues', scope: 'global', text: 'github gitlab bitbucket issues assigned assignee show visibility' },
  { id: 'updates', section: 'updates', scope: 'global', text: 'updates release check automatic download' },
  { id: 'shortcuts', section: 'shortcuts', scope: 'global', text: 'keyboard shortcuts keymap hotkeys bindings' },
];

export type FilterSettingHitsOptions = {
  scope?: SettingsScope;
  hits?: SettingSearchHit[];
};

export function filterSettingHits(
  query: string,
  options?: FilterSettingHitsOptions,
): SettingSearchHit[] {
  const source = options?.hits ?? SETTING_SEARCH_HITS;
  const scoped = options?.scope ? source.filter((hit) => hit.scope === options.scope) : source;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return scoped;
  return scoped.filter((hit) => {
    const haystack = `${hit.text} ${hit.section}`.toLowerCase();
    return terms.every((term) => haystack.includes(term));
  });
}
