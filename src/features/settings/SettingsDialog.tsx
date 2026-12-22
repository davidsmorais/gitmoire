import { failToast } from '@/shared/copy';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Check,
  ChevronDown,
  CircleDot,
  Code,
  Copy,
  FolderOpen,
  Github,
  ImagePlus,
  Keyboard,
  KeyRound,
  Lock,
  Minus,
  Moon,
  MoreHorizontal,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Smile,
  Sparkles,
  SquareTerminal,
  Sun,
  Trash2,
  User,
  UserRound,
  UsersRound,
  WandSparkles,
  Webhook,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import {
  AI_PROVIDER_PRESETS,
  ATOMIC_COMMITS_INSTRUCTIONS,
  ATOMIC_STYLE_MODES,
  BUILTIN_REVIEW_PRESETS,
  COMMIT_PREFIX_MAX,
  COMMIT_STYLE_PRESETS,
  DEFAULT_COMMIT_PREFIXES,
  GITMOJI,
  PROJECT_REVIEW_FILE,
  applyCommitPrefix,
  listAiModels,
  renderCommitPrefix,
  resolveCommitPrefix,
  type AiProviderKind,
  type AtomicStyleMode,
  type CommitPrefixList,
  type CommitStylePreset,
} from '@darkmagicstudios/core';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Hint,
  Input,
  Kbd,
  Logo,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
  Textarea,
  cn,
} from '@darkmagicstudios/design-system';
import { ipc, pickFile, type CliToolStatus, type HostingAccount } from '@/core/ipc';
import { copyDiagnostics } from './copyDiagnostics';
import { Avatar } from '@/components/Avatar';
import { confirmDialog } from '@/components/confirm';
import { useRepo } from '@/features/repository/store';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import { LogoPickerDialog } from '@/features/home/LogoPickerDialog';
import { DEFAULT_SIDEBAR_ELEMENTS, SIDEBAR_ELEMENT_LABELS, useUi, type SidebarElementsVisibility } from '@/features/ui/store';
import {
  ACCENTS,
  DEFAULT_INTERFACE_FONT,
  DEFAULT_TERMINAL_FONT,
  INTERFACE_FONT_SIZE_DEFAULT,
  INTERFACE_FONT_SIZE_MAX,
  INTERFACE_FONT_SIZE_MIN,
  STARTUP_TARGETS,
  TERMINAL_WALLPAPER_MAX_BLUR_PX,
  TERMINAL_WALLPAPER_OPACITY_DEFAULT,
  THEMES,
  hexToHslTriplet,
  splitCommandLine,
  themeBase,
  useSettings,
  ZOOM_MAX,
  ZOOM_MIN,
  type IdentityProfile,
  type StartupTarget,
} from './store';
import {
  GRAPH_HUE_SHIFT_MAX,
  GRAPH_HUE_SHIFT_MIN,
  GRAPH_PRESETS,
  resolveGraphColors,
  shiftGraphColors,
} from './graphColors';
import { applyProfileToRepo } from './profiles';
import { installCliTool } from './cliTool';
import { useEditors } from './editors';
import { AccountsTab, providerIcon } from './AccountsTab';
import { OmarchyThemeOption } from './OmarchyThemeOption';
import { OmarchyAccentOption } from './OmarchyAccentOption';
import { useOmarchyAvailable } from './useOmarchySync';
import { disableOmarchyWallpaperMirror, enableOmarchyWallpaperMirror } from './omarchyWallpaper';
import { Field, SettingCard, SettingEmpty, SettingRow } from './SettingCard';
import { RepoJumpShortcutsCard } from './RepoJumpShortcutsCard';
import { HooksSettings } from './HooksSettings';
import { ActionsSettings } from '@/features/actions/ActionsSettings';
import { UpdatesSettings } from '@/features/updater/UpdatesSettings';
import { getAiProvider } from '@/features/ai/client';
import { modKey } from '@/shared/utils';
import { ShortcutLabel } from '@/components/ShortcutLabel';
import { KEYMAP } from '@/shared/keymap';
import { KeymapList } from '@/components/KeymapList';
import {
  AGENT_COLOR_CHOICES,
  DEFAULT_AGENT_STYLE,
  KNOWN_AGENT_IDS,
  resolveAgentStyle,
  styleForAgent,
} from '@/features/agents/agentStyle';
import { AgentStyleCard } from '@/features/agents/AgentStyleCard';
import { useAgents } from '@/features/agents/store';
import { SIDEBAR_SECTIONS as SIDEBAR_SECTIONS_FOR_AGENTS } from '@/features/agents/sidebarLayout';
import { QuickCommitsCard } from './QuickCommitsSettings';
import { OrchestrationRolesCard } from '@/features/orchestra/OrchestrationRolesCard';
import { filterSettingHits, type SettingsSectionId } from './settingsSearch';
import {
  firstSectionForScope,
  scopeForSearchHit,
  scopeForSectionIntent,
  sectionsForScope,
  type SettingsScope,
} from './settingsScope';
import {
  SettingsDialogRepoProvider,
  useSettingsEditRepoPath,
  useSettingsPickedRepo,
  type SettingsPickedRepo,
} from './settingsDialogRepo';
import {
  TaskBranchTemplateCard,
  TaskProvidersCard,
  TaskSettings,
} from '@/features/tasks/TaskSettings';
import { useForge } from '@/features/forge/store';

type SectionId = 'appearance' | 'git' | 'incantations' | 'worktrees' | 'hooks' | 'actions' | 'accounts' | 'ai' | 'issues' | 'updates' | 'shortcuts';

const SECTIONS: Array<{
  id: SectionId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'appearance', label: 'Glamour', description: 'Theme, accent color, graph colors, fonts, zoom, motion and startup', icon: Palette },
  { id: 'git', label: 'Git', description: 'Auto fetch, pull requests, command line, identity and profiles', icon: User },
  { id: 'incantations', label: 'Incantations', description: 'Commit message presets — prefixes, style and quick commits', icon: WandSparkles },
  { id: 'worktrees', label: 'Worktrees', description: 'Default location, setup script, and cleanup for linked worktrees', icon: FolderOpen },
  { id: 'hooks', label: 'Hooks', description: 'Inspect and toggle git hooks, and run them on commit', icon: Webhook },
  { id: 'actions', label: 'Commands', description: 'Custom commands that open a terminal tab or run in the background, with palette and summon shortcuts', icon: Zap },
  { id: 'accounts', label: 'Wards', description: 'https:// remotes use accounts · git@ remotes use SSH keys', icon: Github },
  { id: 'ai', label: 'AI Assistant', description: 'Provider, connection and message style', icon: Sparkles },
  { id: 'issues', label: 'Issues', description: 'Task providers, branch template, GitHub issues visibility, and Linear mapping per repository', icon: CircleDot },
  { id: 'updates', label: 'Updates', description: 'Automatic checks against the releases repo', icon: RefreshCw },
  { id: 'shortcuts', label: 'Keyboard shortcuts', description: 'Every shortcut, by screen', icon: Keyboard },
];

function SshCard() {
  const settings = useSettings();
  const [publicKey, setPublicKey] = useState('');
  const [busy, setBusy] = useState(false);

  const keyPath = settings.sshKeyPath.trim() || '~/.ssh/id_ed25519';

  const showPublicKey = async () => {
    setBusy(true);
    try {
      setPublicKey(await ipc.sshPublicKey(keyPath));
    } catch (error) {
      setPublicKey('');
      toast.error(`${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  const generate = async () => {
    setBusy(true);
    try {
      const created = await ipc.sshKeyGenerate('~/.ssh/gitmoire_ed25519', 'gitmoire');
      settings.setSshKeyPath(created.path);
      setPublicKey(created.publicKey);
      toast.success(`Created ${created.path} — add the public key to your host`, {
        description:
          'Other tools keep using ~/.ssh/id_* unless you add this path to ~/.ssh/config.',
      });
    } catch (error) {
      toast.error(`${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingCard
      title="SSH"
      description="Used for git@… remotes; https:// remotes use the accounts above instead."
    >
      <div className="flex flex-col gap-3">
        <SettingRow
          title="Use the SSH agent"
          description="Tried before any key file, and the only way a passphrase-protected key can work."
          control={<Switch checked={settings.sshUseAgent} onCheckedChange={settings.setSshUseAgent} />}
        />

        <Field label="Private key">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <KeyRound className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
              <Input
                className="pl-8"
                value={settings.sshKeyPath}
                onChange={(e) => settings.setSshKeyPath(e.target.value)}
                placeholder="~/.ssh/id_ed25519"
              />
            </div>
            <Hint label="Browse for a key">
              <Button
                variant="secondary"
                size="icon"
                aria-label="Browse for a private key"
                onClick={async () => {
                  const picked = await pickFile('Choose an SSH private key');
                  if (picked) settings.setSshKeyPath(picked);
                }}
              >
                <FolderOpen />
              </Button>
            </Hint>
          </div>
        </Field>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void showPublicKey()}>
            Show public key
          </Button>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void generate()}>
            {busy ? <Spinner /> : null}
            Generate a key
          </Button>
        </div>

        {publicKey && (
          <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-raised p-2.5">
            <p className="break-all font-mono text-xs text-muted">{publicKey}</p>
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => {
                void navigator.clipboard.writeText(publicKey);
                toast.success('Public key copied — paste it into your host');
              }}
            >
              <Copy /> Copy public key
            </Button>
          </div>
        )}
      </div>
    </SettingCard>
  );
}

function CredentialHelperCard() {
  const useCredentialHelper = useSettings((s) => s.useCredentialHelper);
  const setUseCredentialHelper = useSettings((s) => s.setUseCredentialHelper);
  return (
    <SettingCard
      title="System credential helper"
      description="After your accounts, fall back to credentials saved by git or another client. Turn off to test the accounts on their own."
      action={<Switch checked={useCredentialHelper} onCheckedChange={setUseCredentialHelper} />}
    />
  );
}

function ModelField() {
  const ai = useSettings((s) => s.ai);
  const setAi = useSettings((s) => s.setAi);
  const [models, setModels] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const preset = AI_PROVIDER_PRESETS[ai.provider];

  useEffect(() => {
    setModels([]);
    setOpen(false);
  }, [ai.provider]);

  const load = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (models.length > 0) {
      setOpen(true);
      return;
    }
    const { ai: current } = useSettings.getState();
    if (preset.needsApiKey && !current.apiKey) {
      toast.info('Enter your API key first — the model list is specific to your account');
      return;
    }
    setLoading(true);
    try {
      const found = await listAiModels({ ...current, baseUrl: current.baseUrl || undefined }, (request) =>
        ipc.httpRequest(request),
      );
      setModels(found);
      setOpen(found.length > 0);
      if (found.length === 0) toast.info('The provider returned no models');
    } catch (error) {
      toast.error(`Could not load models: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setLoading(false);
    }
  };

  const refresh = async () => {
    setModels([]);
    setOpen(false);
    await load();
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">
          Model <span className="font-normal text-faint">· type any name or load the list your key can access</span>
        </span>
        <div className="flex items-center gap-1">
          {models.length > 0 && !open && (
            <Hint label="Fetch the list again">
              <Button variant="ghost" size="icon-sm" aria-label="Refresh model list" onClick={() => void refresh()} disabled={loading}>
                <RefreshCw className="size-3.5" />
              </Button>
            </Hint>
          )}
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Spinner /> : <ChevronDown className={cn('size-3.5 transition-transform', open && 'rotate-180')} />}
            {open ? 'Hide models' : models.length > 0 ? 'Show models' : 'Load models'}
          </Button>
        </div>
      </div>
      <Input
        value={ai.model}
        onChange={(e) => setAi({ model: e.target.value })}
        placeholder={preset.defaultModel}
      />
      {open && (
        <div className="max-h-44 overflow-y-auto rounded-md border border-border-subtle">
          {models.map((model) => {
            const isActive = ai.model === model;
            return (
              <button
                key={model}
                onClick={() => {
                  setAi({ model });
                  setOpen(false);
                }}
                className={cn(
                  'flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors',
                  isActive ? 'bg-primary/10 text-foreground' : 'hover:bg-surface-raised',
                )}
              >
                <span className="min-w-0 flex-1 truncate font-mono text-xs">{model}</span>
                {isActive && <Check className="size-3.5 shrink-0 text-primary" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function CliAgentPicker() {
  const ai = useSettings((s) => s.ai);
  const agents = useAgents((s) => s.detected);
  const scanning = useAgents((s) => s.detecting);
  const refreshDetected = useAgents((s) => s.refreshDetected);
  const ensureDetected = useAgents((s) => s.ensureDetected);

  const scan = useCallback(async () => {
    try {
      const found = await refreshDetected();
      const { ai: current, setAi } = useSettings.getState();
      if (found.length > 0 && !found.some((a) => a.id === current.cliAgent)) {
        setAi({ cliAgent: found[0].id as typeof current.cliAgent, cliPath: found[0].path });
      } else {
        const selected = found.find((a) => a.id === current.cliAgent);
        if (selected && selected.path !== current.cliPath) setAi({ cliPath: selected.path });
      }
    } catch {
    }
  }, [refreshDetected]);

  useEffect(() => {
    void ensureDetected().then((found) => {
      const { ai: current, setAi } = useSettings.getState();
      if (found.length > 0 && !found.some((a) => a.id === current.cliAgent)) {
        setAi({ cliAgent: found[0].id as typeof current.cliAgent, cliPath: found[0].path });
      }
    }).catch(() => undefined);
  }, [ensureDetected]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">Detected on this machine</span>
        <Button variant="ghost" size="sm" onClick={() => void scan()} disabled={scanning}>
          {scanning ? <Spinner /> : <RefreshCw className="size-3.5" />}
          Scan again
        </Button>
      </div>
      {agents.map((agent) => {
        const isActive = ai.cliAgent === agent.id;
        return (
          <button
            key={agent.id}
            onClick={() => useSettings.getState().setAi({ cliAgent: agent.id, cliPath: agent.path })}
            className={cn(
              'flex items-center gap-3 rounded-lg border p-3 text-left transition-colors',
              isActive ? 'border-primary/40 bg-primary/5' : 'border-border-subtle bg-surface-raised/40 hover:border-border',
            )}
          >
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-md',
                isActive ? 'bg-primary/15 text-primary' : 'bg-surface text-muted',
              )}
            >
              <SquareTerminal className="size-4" />
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                <span className="truncate">{agent.label}</span>
                {isActive && (
                  <Badge tone="primary">
                    <Check className="size-3" /> In use
                  </Badge>
                )}
                {agent.version && <span className="font-mono text-[11px] font-normal text-faint">{agent.version}</span>}
              </p>
              <p className="truncate font-mono text-[11px] text-faint">{agent.path}</p>
            </div>
          </button>
        );
      })}
      {scanning && agents.length === 0 && (
        <div className="flex items-center gap-2.5 rounded-md border border-border-subtle p-2.5">
          <div className="size-8 animate-pulse rounded-md bg-surface-raised" />
          <div className="flex flex-1 flex-col gap-1.5">
            <div className="h-3.5 w-32 animate-pulse rounded bg-surface-raised" />
            <div className="h-3 w-56 animate-pulse rounded bg-surface-raised" />
          </div>
        </div>
      )}
      {!scanning && agents.length === 0 && (
        <SettingEmpty
          icon={<SquareTerminal className="size-4" />}
          title="No AI CLI found"
          description="Install Claude Code, Codex CLI, Gemini CLI, OpenCode, Cursor Agent or Antigravity CLI, then scan again."
          action={
            <Button variant="secondary" size="sm" onClick={() => void scan()}>
              <RefreshCw className="size-3.5" /> Scan again
            </Button>
          }
        />
      )}
      <p className="mt-1 text-[11px] leading-relaxed text-faint">
        Requests run through the CLI on this machine with its own login and quota. gitmoire stores no key and
        sends nothing anywhere itself.
      </p>
    </div>
  );
}

function AgentCommandsCard() {
  const commands = useSettings((s) => s.agentCommands);
  const updateAgentCommand = useSettings((s) => s.updateAgentCommand);
  const [name, setName] = useState('');
  const [commandDraft, setCommandDraft] = useState('');
  const parts = splitCommandLine(commandDraft);
  const canAdd = parts.length > 0;

  const add = () => {
    if (!canAdd) return;
    const [program, ...args] = parts;
    const fallback = AGENT_COLOR_CHOICES[commands.length % AGENT_COLOR_CHOICES.length];
    useSettings.getState().addAgentCommand({
      name: name.trim() || program,
      program,
      args,
      color: fallback,
    });
    setName('');
    setCommandDraft('');
  };

  const shortcutTakenBy = (shortcut: string, selfId: string) =>
    commands.find((c) => c.id !== selfId && c.shortcut === shortcut);

  return (
    <SettingCard
      title="Custom agents"
      description="Launch any installed tool from the Agents tab. Each entry has its own color, icon, and Alt+Shift+1…9 summon shortcut."
    >
      <div className="flex flex-col gap-2">
        {commands.map((command) => {
          const color = command.color || DEFAULT_AGENT_STYLE.color;
          const icon = command.icon || DEFAULT_AGENT_STYLE.icon;
          const clash = command.shortcut ? shortcutTakenBy(command.shortcut, command.id) : undefined;
          const label = command.name.trim() || command.program;
          return (
            <AgentStyleCard
              key={command.id}
              seed={command.id}
              title={command.name}
              subtitle={[command.program, ...command.args].join(' ')}
              color={color}
              icon={icon}
              avatar={command.avatar}
              shortcut={command.shortcut ?? ''}
              clash={clash ? clash.name.trim() || clash.program : undefined}
              onStyleChange={(patch) => updateAgentCommand(command.id, patch)}
              onShortcutChange={(shortcut) => updateAgentCommand(command.id, { shortcut })}
              trailing={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${label}`}
                  onClick={() => useSettings.getState().removeAgentCommand(command.id)}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              }
            />
          );
        })}
        {commands.length === 0 && <p className="text-[11px] text-faint">No custom agents yet.</p>}
        <div className="mt-1 flex flex-col gap-3 border-t border-border-subtle pt-3 sm:flex-row sm:items-end">
          <div className="sm:w-44">
            <Field label="Name" hint="optional">
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="My agent" />
            </Field>
          </div>
          <div className="min-w-0 flex-1">
            <Field label="Command">
              <Input
                value={commandDraft}
                onChange={(e) => setCommandDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') add();
                }}
                placeholder="my-agent --flag"
                className="font-mono"
              />
            </Field>
          </div>
          <Button variant="secondary" onClick={add} disabled={!canAdd}>
            <Plus className="size-3.5" /> Add
          </Button>
        </div>
      </div>
    </SettingCard>
  );
}

function BuiltinAgentsCard() {
  const builtinAgents = useSettings((s) => s.builtinAgents);
  const commands = useSettings((s) => s.agentCommands);
  const setBuiltinAgent = useSettings((s) => s.setBuiltinAgent);
  const resetBuiltinAgent = useSettings((s) => s.resetBuiltinAgent);

  const shortcutTakenBy = (shortcut: string, selfId: string) => {
    const custom = commands.find((c) => c.shortcut === shortcut);
    if (custom) return custom.name.trim() || custom.program;
    const other = KNOWN_AGENT_IDS.find(
      (id) => id !== selfId && builtinAgents[id]?.shortcut === shortcut,
    );
    if (other) return styleForAgent(other) ? other : other;
    return undefined;
  };

  return (
    <SettingCard
      title="Built-in agents"
      description="Customize detected CLIs with their own color, icon, and summon shortcut. Shortcuts share the Alt+Shift+1…9 pool with custom agents and commands."
    >
      <div className="flex flex-col gap-2">
        {KNOWN_AGENT_IDS.map((id) => {
          const override = builtinAgents[id] ?? { color: '', icon: '', shortcut: '' };
          const style = resolveAgentStyle(id, override);
          const baseLabel: Record<string, string> = {
            claude: 'Claude Code',
            codex: 'Codex CLI',
            gemini: 'Gemini CLI',
            opencode: 'OpenCode',
            antigravity: 'Antigravity CLI',
            cursor: 'Cursor Agent',
            vibe: 'Vibe CLI',
          };
          const clash = override.shortcut ? shortcutTakenBy(override.shortcut, id) : undefined;
          const customized = Boolean(override.color || override.icon || override.shortcut || override.avatar);
          return (
            <AgentStyleCard
              key={id}
              seed={id}
              title={baseLabel[id] ?? id}
              subtitle={`detected:${id}`}
              color={style.color}
              icon={style.icon}
              avatar={style.avatar}
              shortcut={override.shortcut}
              clash={clash}
              onStyleChange={(patch) => setBuiltinAgent(id, patch)}
              onShortcutChange={(shortcut) => setBuiltinAgent(id, { shortcut })}
              trailing={
                customized ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Reset ${baseLabel[id] ?? id}`}
                    title="Reset to default"
                    onClick={() => resetBuiltinAgent(id)}
                  >
                    <RotateCcw className="size-3.5" />
                  </Button>
                ) : null
              }
            />
          );
        })}
      </div>
    </SettingCard>
  );
}

function CommitPrefixCard({ settingId = 'commit-prefix' }: { settingId?: string }) {
  const editPath = useSettingsEditRepoPath();
  const picked = useSettingsPickedRepo();
  const repoPath = editPath;
  const repoName = picked?.name ?? null;
  const globalLists = useSettings((s) => s.commitPrefixes);
  const listsOverrides = useSettings((s) => s.commitPrefixesOverrides);
  const globalTemplate = useSettings((s) => s.commitPrefixTemplate);
  const templateOverrides = useSettings((s) => s.commitPrefixTemplateOverrides);
  const setLists = useSettings((s) => s.setCommitPrefixes);
  const setTemplate = useSettings((s) => s.setCommitPrefixTemplate);
  const setRepoLists = useSettings((s) => s.setRepoCommitPrefixes);
  const setRepoTemplate = useSettings((s) => s.setRepoCommitPrefixTemplate);

  const overriddenLists = repoPath
    ? Object.prototype.hasOwnProperty.call(listsOverrides, repoPath)
    : false;
  const overriddenTemplate = repoPath
    ? Object.prototype.hasOwnProperty.call(templateOverrides, repoPath)
    : false;
  const overridden = overriddenLists || overriddenTemplate;
  const shownLists =
    repoPath && overriddenLists ? (listsOverrides[repoPath] ?? []) : globalLists;
  const shownTemplate =
    repoPath && overriddenTemplate ? (templateOverrides[repoPath] ?? '') : globalTemplate;

  const writeLists = (next: CommitPrefixList[]) => {
    if (repoPath && overriddenLists) setRepoLists(repoPath, next);
    else setLists(next);
  };
  const writeTemplate = (next: string) => {
    if (repoPath && overriddenTemplate) setRepoTemplate(repoPath, next);
    else setTemplate(next);
  };
  const customizeForRepo = () => {
    if (!repoPath) return;
    if (!overriddenLists) setRepoLists(repoPath, globalLists);
    if (!overriddenTemplate) setRepoTemplate(repoPath, globalTemplate);
  };
  const resetToDefault = () => {
    if (!repoPath) return;
    if (overriddenLists) setRepoLists(repoPath, null);
    if (overriddenTemplate) setRepoTemplate(repoPath, null);
  };

  const updateList = (id: string, patch: Partial<CommitPrefixList>) => {
    writeLists(shownLists.map((list) => (list.id === id ? { ...list, ...patch } : list)));
  };
  const removeList = (id: string) => writeLists(shownLists.filter((list) => list.id !== id));
  const addList = () => writeLists([...shownLists, { id: crypto.randomUUID(), name: '', values: [] }]);
  const addGitmojiList = () =>
    writeLists([
      ...shownLists,
      ...DEFAULT_COMMIT_PREFIXES.map((list) => ({ ...list, id: crypto.randomUUID() })),
    ]);
  const insertGitmoji = (id: string, emoji: string, label: string) => {
    const list = shownLists.find((entry) => entry.id === id);
    if (!list) return;
    updateList(id, { values: [...list.values, `${emoji} ${label}`] });
  };

  const sampleValues = shownLists.map(
    (list) => list.values.find((value) => value.trim())?.trim() ?? list.name.trim(),
  );
  const preview = applyCommitPrefix(
    renderCommitPrefix(shownLists, sampleValues, shownTemplate),
    'your summary',
  );

  return (
    <SettingCard
      settingId={settingId}
      title="Commit prefix lists"
      description={`Up to ${COMMIT_PREFIX_MAX} lists you pick from the commit box. Focusing the commit box opens the first list — type to search it, Esc skips to the next list, and typing a value that doesn't exist offers to add it. Choosing a value advances to the next list, then to the summary. A template shapes how the picked values are combined.`}
      action={
        <Button
          variant="secondary"
          size="sm"
          disabled={shownLists.length >= COMMIT_PREFIX_MAX}
          onClick={addList}
        >
          <Plus className="size-3.5" /> Add list
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 rounded-md border border-border-subtle bg-surface-raised/40 px-2.5 py-1.5">
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
            <span className="truncate">
              {repoName ? `Prefixes for ${repoName}` : 'Default prefixes'}
            </span>
            {repoPath && (
              <Badge tone={overridden ? 'primary' : 'neutral'}>
                {overridden ? 'Overridden' : 'Inherited'}
              </Badge>
            )}
          </span>
          {repoPath ? (
            overridden ? (
              <Button variant="ghost" size="sm" onClick={resetToDefault}>
                Reset to default
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={customizeForRepo}>
                Customize for this repo
              </Button>
            )
          ) : (
            <span className="shrink-0 text-[11px] text-faint">Default for new repositories</span>
          )}
        </div>
        {!repoPath || overridden ? null : (
          <p className="text-[11px] leading-relaxed text-faint">
            Showing the default. Customize for this repo to give it its own lists and template.
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <Field label="Template" hint="optional">
            <Input
              value={shownTemplate}
              onChange={(e) => writeTemplate(e.target.value)}
              placeholder="<type>(<scope>):"
              aria-label="Commit prefix template"
              className="h-8 font-mono text-xs"
            />
          </Field>
          <p className="text-[11px] leading-relaxed text-faint">
            Reference each list by name, e.g. <span className="font-mono">&lt;type&gt;</span> and{' '}
            <span className="font-mono">&lt;scope&gt;</span>. Leave blank to join the picked values
            with a space and a colon.
          </p>
          <p className="flex flex-wrap items-center gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs text-muted">
            Preview <span className="font-mono text-foreground">{preview}</span>
          </p>
        </div>
        {shownLists.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed border-border-subtle px-3 py-2.5">
          <p className="text-xs text-faint">
            No prefix lists. Add one to pick prefixes like <span className="font-mono">✨ feat</span> or{' '}
            <span className="font-mono">backend</span> from the commit box.
          </p>
          <Button variant="secondary" size="sm" onClick={addGitmojiList}>
            <Smile className="size-3.5" /> Add gitmoji list
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {shownLists.map((list) => (
            <div
              key={list.id}
              className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-surface-raised/40 p-2.5"
            >
              <div className="flex items-center gap-2">
                <Input
                  value={list.name}
                  onChange={(e) => updateList(list.id, { name: e.target.value })}
                  placeholder="List name, e.g. type or scope"
                  aria-label="Prefix list name"
                  className="h-8 flex-1 text-xs"
                />
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <Smile className="size-3.5" /> Gitmoji
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
                    {GITMOJI.map((entry) => (
                      <DropdownMenuItem
                        key={entry.label}
                        onClick={() => insertGitmoji(list.id, entry.emoji, entry.label)}
                      >
                        <span className="w-5 text-center">{entry.emoji}</span> {entry.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${list.name || 'list'}`}
                  onClick={() => removeList(list.id)}
                >
                  <Trash2 className="size-3.5 text-danger" />
                </Button>
              </div>
              <Textarea
                value={list.values.join('\n')}
                onChange={(e) => updateList(list.id, { values: e.target.value.split('\n') })}
                placeholder={'One prefix per line, e.g.\n✨ feat\n🐛 fix'}
                aria-label="Prefix values"
                rows={3}
                className="font-mono text-xs"
              />
            </div>
          ))}
          </div>
        )}
      </div>
    </SettingCard>
  );
}

function CommitStyleCard({
  settingId = 'commit-style',
  rulesOnly = false,
}: {
  settingId?: string;
  rulesOnly?: boolean;
}) {
  const commit = useSettings((s) => s.aiStyle.commit);
  const setCommitStyle = useSettings((s) => s.setCommitStyle);
  const rulesOverrides = useSettings((s) => s.prefixRulesOverrides);
  const setRepoRules = useSettings((s) => s.setRepoPrefixRules);
  const editPath = useSettingsEditRepoPath();
  const picked = useSettingsPickedRepo();
  const openRepo = useRepo((s) => s.repo);
  const branch =
    editPath && openRepo?.path === editPath ? (useRepo.getState().status?.branch ?? null) : null;
  const repoPath = editPath;
  const repoName = picked?.name ?? null;
  const overriddenRules = repoPath
    ? Object.prototype.hasOwnProperty.call(rulesOverrides, repoPath)
    : false;
  const prefixRules =
    repoPath && overriddenRules ? (rulesOverrides[repoPath] ?? []) : commit.prefixRules;

  const writeRules = (next: Array<{ pattern: string; prefix: string }>) => {
    if (repoPath && overriddenRules) setRepoRules(repoPath, next);
    else setCommitStyle({ prefixRules: next });
  };
  const updateRule = (index: number, patch: Partial<{ pattern: string; prefix: string }>) => {
    writeRules(prefixRules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule)));
  };
  const removeRule = (index: number) => {
    writeRules(prefixRules.filter((_, i) => i !== index));
  };

  const preview = branch ? resolveCommitPrefix(prefixRules, branch) : null;

  return (
    <SettingCard
      settingId={settingId}
      title="Commit message style"
      description={COMMIT_STYLE_PRESETS[commit.preset].description}
      action={
        rulesOnly ? undefined : (
          <Select
            value={commit.preset}
            onValueChange={(value) => setCommitStyle({ preset: value as CommitStylePreset })}
          >
            <SelectTrigger className="h-8 w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(COMMIT_STYLE_PRESETS) as CommitStylePreset[]).map((preset) => (
                <SelectItem key={preset} value={preset}>
                  {COMMIT_STYLE_PRESETS[preset].label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )
      }
    >
      <div className="flex flex-col gap-3">
        {!rulesOnly && commit.preset === 'custom' && (
          <Field label="Your convention, in plain words">
            <Textarea
              value={commit.instructions}
              onChange={(e) => setCommitStyle({ instructions: e.target.value })}
              placeholder={
                'e.g. Start with the affected module in brackets, write in past tense, and never use conventional-commit types.'
              }
              rows={3}
            />
          </Field>
        )}
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-4 rounded-md border border-border-subtle bg-surface-raised/40 px-2.5 py-1.5">
            <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
              <span className="truncate">
                {repoName ? `Branch rules for ${repoName}` : 'Branch prefix rules'}
              </span>
              {repoPath && (
                <Badge tone={overriddenRules ? 'primary' : 'neutral'}>
                  {overriddenRules ? 'Overridden' : 'Inherited'}
                </Badge>
              )}
            </span>
            {repoPath ? (
              overriddenRules ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => repoPath && setRepoRules(repoPath, null)}
                >
                  Reset to default
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => repoPath && setRepoRules(repoPath, commit.prefixRules)}
                >
                  Customize for this repo
                </Button>
              )
            ) : rulesOnly ? null : (
              <span className="shrink-0 text-[11px] text-faint">Open a repository to override per repo</span>
            )}
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">
              Branch prefix rules <span className="font-normal text-faint">· first match wins, applied by gitmoire itself</span>
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => writeRules([...prefixRules, { pattern: '', prefix: '' }])}
            >
              <Plus className="size-3.5" />
              Add rule
            </Button>
          </div>
          {prefixRules.length > 0 ? (
            <div className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border-subtle bg-surface-raised/40">
              <div className="grid grid-cols-[1fr_auto_1fr_28px] items-center gap-2 px-2.5 pt-2 text-[10px] font-semibold uppercase tracking-wide text-faint">
                <span>Branch matches</span>
                <span />
                <span>Message starts with</span>
                <span />
              </div>
              {prefixRules.map((rule, index) => (
                <div key={index} className="grid grid-cols-[1fr_auto_1fr_28px] items-center gap-2 px-2.5 py-2">
                  <Input
                    value={rule.pattern}
                    onChange={(e) => updateRule(index, { pattern: e.target.value })}
                    placeholder="feature/*"
                    className="h-8 font-mono text-xs"
                  />
                  <span className="text-xs text-faint">→</span>
                  <Input
                    value={rule.prefix}
                    onChange={(e) => updateRule(index, { prefix: e.target.value })}
                    placeholder="[{suffix}]"
                    className="h-8 font-mono text-xs"
                  />
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Remove rule"
                    onClick={() => removeRule(index)}
                  >
                    <Trash2 className="size-3.5 text-danger" />
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border-subtle px-3 py-2.5 text-xs text-faint">
              No rules. Add one to prefix messages by branch, for example{' '}
              <span className="font-mono">feature/*</span> → <span className="font-mono">[{'{suffix}'}]</span>.
            </p>
          )}
          <p className="text-[11px] leading-relaxed text-faint">
            <span className="font-mono">*</span> matches any part of the branch name. Prefix tokens:{' '}
            <span className="font-mono">{'{branch}'}</span>, <span className="font-mono">{'{suffix}'}</span>,{' '}
            <span className="font-mono">{'{ticket}'}</span>.
          </p>
          {!repoPath || overriddenRules ? null : (
            <p className="text-[11px] leading-relaxed text-faint">
              Showing the default. Customize for this repo to give it its own branch rules.
            </p>
          )}
          {branch && prefixRules.length > 0 && (
            <p className="flex flex-wrap items-center gap-1.5 rounded-md border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs text-muted">
              On <span className="font-mono text-foreground">{branch}</span>
              {preview ? (
                <>
                  messages start with <span className="font-mono text-foreground">{preview}</span>
                </>
              ) : (
                <>messages get no prefix, no rule matches</>
              )}
            </p>
          )}
        </div>
      </div>
    </SettingCard>
  );
}

function CliToolCard() {
  const [status, setStatus] = useState<CliToolStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void ipc.cliStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  const install = async () => {
    setBusy(true);
    try {
      setStatus(await installCliTool());
    } catch (error) {
      toast.error(`Could not install: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  const uninstall = async () => {
    setBusy(true);
    try {
      await ipc.cliUninstall();
      setStatus(null);
      toast.success('Command line tool removed');
    } catch (error) {
      toast.error(`Could not uninstall: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingCard
      title="Command line tool"
      description="Open or clone a repository from the terminal as gitmoire or the short gitmo. Run gitmo --help for the full usage."
      action={
        status ? (
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void uninstall()}>
            Uninstall
          </Button>
        ) : (
          <Button size="sm" disabled={busy} onClick={() => void install()}>
            Install
          </Button>
        )
      }
    >
      <pre className="whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-muted">
        {`gitmoire
gitmoire open [path]
gitmoire clone [-b branch] <url>`}
      </pre>
      {status && (
        <p className="mt-1 text-[11px] leading-relaxed text-faint">
          {status.path}
          {status.aliasPath && ' · also gitmo'}
          {status.outdated && ' · out of date, press Install to update'}
        </p>
      )}
      {status && status.path.includes('/.local/bin/') && (
        <p className="mt-1 text-[11px] leading-relaxed text-muted">
          ~/.local/bin is not on PATH in every shell. If gitmo is not found, add this line to your shell profile:{' '}
          <code className="rounded bg-surface-raised px-1 font-mono">export PATH="$HOME/.local/bin:$PATH"</code>
        </p>
      )}
    </SettingCard>
  );
}

function EditorCard() {
  const editorId = useSettings((s) => s.editorId);
  const setEditorId = useSettings((s) => s.setEditorId);
  const { editors, loading, rescan } = useEditors();
  const activeId = editors.some((e) => e.id === editorId) ? editorId : (editors[0]?.id ?? null);

  return (
    <SettingCard
      title="External editor"
      description="Open the repository or a file in an editor installed on this machine, from the toolbar, the palette and the file menus."
      action={
        <Button variant="ghost" size="sm" onClick={() => void rescan()} disabled={loading}>
          {loading ? <Spinner /> : <RefreshCw className="size-3.5" />}
          Scan again
        </Button>
      }
    >
      {editors.length === 0 && !loading ? (
        <SettingEmpty
          icon={<Code className="size-4" />}
          title="No editor found"
          description="Install your editor's command line launcher (VS Code calls it the shell command) and scan again."
        />
      ) : (
        <div className="flex flex-col gap-1.5">
          {editors.map((editor) => {
            const isActive = editor.id === activeId;
            return (
              <button
                key={editor.id}
                onClick={() => setEditorId(editor.id)}
                aria-pressed={isActive}
                className={cn(
                  'flex items-center gap-3 rounded-lg border p-3 text-left transition-colors',
                  isActive ? 'border-primary/40 bg-primary/5' : 'border-border-subtle bg-surface-raised/40 hover:border-border',
                )}
              >
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-md',
                    isActive ? 'bg-primary/15 text-primary' : 'bg-surface text-muted',
                  )}
                >
                  <Code className="size-4" />
                </span>
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <span className="truncate">{editor.label}</span>
                    {isActive && (
                      <Badge tone="primary">
                        <Check className="size-3" /> In use
                      </Badge>
                    )}
                  </p>
                  <p className="truncate font-mono text-[11px] text-faint">{editor.path}</p>
                </div>
              </button>
            );
          })}
          {loading && editors.length === 0 && (
            <div className="flex items-center gap-2.5 rounded-md border border-border-subtle p-2.5">
              <div className="size-8 animate-pulse rounded-md bg-surface-raised" />
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="h-3.5 w-32 animate-pulse rounded bg-surface-raised" />
                <div className="h-3 w-56 animate-pulse rounded bg-surface-raised" />
              </div>
            </div>
          )}
        </div>
      )}
    </SettingCard>
  );
}

function ReviewStyleCard() {
  const review = useSettings((s) => s.aiStyle.review);
  const setReviewStyle = useSettings((s) => s.setReviewStyle);

  return (
    <SettingCard
      title="AI review conventions"
      description="What the AI reviewer pays attention to when it reviews staged changes. Applies to every repository."
    >
      <div className="flex flex-col gap-2">
        <Textarea
          value={review.instructions}
          onChange={(e) => setReviewStyle({ instructions: e.target.value })}
          placeholder={
            'e.g. Flag any raw SQL outside the repository layer. We use React hooks only, no class components. Be strict about missing error handling and missing tests.'
          }
          rows={4}
        />
        <p className="text-[11px] leading-relaxed text-faint">
          Per-project rules: commit <span className="rounded bg-surface-raised px-1 py-0.5 font-mono">{PROJECT_REVIEW_FILE}</span>{' '}
          to a repository and its content joins these conventions for that repository, so the whole team
          reviews by the same rules. Project rules win on conflict.
        </p>
      </div>
    </SettingCard>
  );
}

function ReviewPresetsCard() {
  const presets = useSettings((s) => s.reviewPresets);
  const setReviewPresets = useSettings((s) => s.setReviewPresets);
  const [label, setLabel] = useState('');
  const [instructions, setInstructions] = useState('');

  const addPreset = () => {
    const cleanLabel = label.trim();
    const cleanInstructions = instructions.trim();
    if (!cleanLabel || !cleanInstructions) return;
    const id = `custom-${Date.now().toString(36)}`;
    setReviewPresets([...presets, { id, label: cleanLabel, instructions: cleanInstructions }]);
    setLabel('');
    setInstructions('');
  };

  const updatePreset = (id: string, patch: { label?: string; instructions?: string }) => {
    setReviewPresets(
      presets.map((preset) => (preset.id === id ? { ...preset, ...patch } : preset)),
    );
  };

  return (
    <SettingCard
      title="Agent review presets"
      description="The focus an installed CLI agent gets when it reviews a diff. Built-ins are fixed; custom presets persist for every repository."
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          {BUILTIN_REVIEW_PRESETS.map((preset) => (
            <div key={preset.id} className="flex items-start gap-2 text-xs">
              <Badge tone="neutral" className="mt-0.5 shrink-0">
                {preset.label}
              </Badge>
              <span className="min-w-0 flex-1 text-muted">{preset.instructions}</span>
            </div>
          ))}
        </div>
        {presets.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-border-subtle pt-3">
            {presets.map((preset) => (
              <div key={preset.id} className="flex flex-col gap-2 rounded-md border border-border-subtle p-2.5">
                <div className="flex items-center gap-2">
                  <Input
                    value={preset.label}
                    aria-label="Preset name"
                    onChange={(event) => updatePreset(preset.id, { label: event.target.value })}
                  />
                  <Hint label="Delete this preset">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete ${preset.label}`}
                      onClick={() => setReviewPresets(presets.filter((entry) => entry.id !== preset.id))}
                    >
                      <Trash2 className="size-3.5 text-danger" />
                    </Button>
                  </Hint>
                </div>
                <Textarea
                  value={preset.instructions}
                  aria-label="Preset instructions"
                  rows={2}
                  onChange={(event) => updatePreset(preset.id, { instructions: event.target.value })}
                />
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">New preset</span>
          <Input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Preset name, e.g. Accessibility"
            aria-label="New preset name"
          />
          <Textarea
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
            placeholder="What should the agent focus on?"
            aria-label="New preset instructions"
            rows={3}
          />
          <Button
            variant="secondary"
            size="sm"
            className="self-start"
            disabled={!label.trim() || !instructions.trim()}
            onClick={addPreset}
          >
            <Plus className="size-3" /> Add preset
          </Button>
        </div>
      </div>
    </SettingCard>
  );
}

function AtomicCommitsCard() {
  const atomic = useSettings((s) => s.aiStyle.atomic);
  const setAtomicStyle = useSettings((s) => s.setAtomicStyle);

  return (
    <SettingCard
      title="Atomic commits"
      description={ATOMIC_STYLE_MODES[atomic.mode].description}
      action={
        <Select
          value={atomic.mode}
          onValueChange={(value) => setAtomicStyle({ mode: value as AtomicStyleMode })}
        >
          <SelectTrigger className="h-8 w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(ATOMIC_STYLE_MODES) as AtomicStyleMode[]).map((mode) => (
              <SelectItem key={mode} value={mode}>
                {ATOMIC_STYLE_MODES[mode].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    >
      {atomic.mode === 'custom' ? (
        <Field label="How to split and word the commits" hint="Replaces the built-in rules">
          <Textarea
            value={atomic.instructions}
            onChange={(e) => setAtomicStyle({ instructions: e.target.value })}
            placeholder={
              'e.g. One commit per ticket number. Prefix each message with the Jira key. Keep test files in the same commit as the code they cover.'
            }
            rows={5}
          />
        </Field>
      ) : (
        <div className="rounded-lg border border-border-subtle bg-surface-raised/40 p-3">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-faint">
            Built-in rules
          </p>
          <p className="text-xs leading-relaxed text-muted">{ATOMIC_COMMITS_INSTRUCTIONS}</p>
        </div>
      )}
    </SettingCard>
  );
}

function AccentCard() {
  const settings = useSettings();
  const repo = useRepo((s) => s.repo);
  const logos = useProjects((s) => s.logos);
  const [customHexDraft, setCustomHexDraft] = useState('#8C15F9');
  const colorInputRef = useRef<HTMLInputElement>(null);
  const repoPath = repo?.path ?? null;
  const hasLogo = repoPath ? Boolean(logoFromMap(logos, repoPath)) : false;
  const lockOn = settings.effectiveLogoAccentLock(repoPath);
  const logoAccentActive =
    hasLogo &&
    lockOn &&
    Boolean(settings.repoLogoAccent) &&
    settings.repoLogoAccentPath === repoPath;
  const overridden = repoPath
    ? Object.prototype.hasOwnProperty.call(settings.logoAccentLockOverrides, repoPath)
    : false;
  const overrideNote = logoAccentActive ? ' · overridden by the logo accent' : '';

  const handleAddCustom = (value?: string) => {
    const raw = (value ?? customHexDraft).trim();
    const normalized = raw.startsWith('#') ? raw : `#${raw}`;
    if (!hexToHslTriplet(normalized)) {
      toast.error('Enter a valid hex color code (e.g. #FE5F55)');
      return;
    }
    settings.addCustomAccent(normalized);
  };

  return (
    <SettingCard
      title="Accent color"
      description="Buttons, highlights and focus follow your accent. Diff colors keep their meaning. Omarchy tracks your Omarchy Linux accent live."
    >
      <div className="flex flex-col gap-3">
        {logoAccentActive && (
          <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface-raised/40 px-2.5 py-1.5">
            <Hint label={repo ? `Logo accent from ${repo.name}` : 'Logo accent'}>
              <span
                aria-label="Logo accent"
                className="flex size-6 items-center justify-center rounded-full"
                style={{ background: settings.repoLogoAccent ?? undefined }}
              >
                <Lock className="size-3 text-white drop-shadow" />
              </span>
            </Hint>
            <span className="min-w-0 truncate text-xs text-muted">
              Logo accent in use{repo ? ` for ${repo.name}` : ''}
            </span>
            <Badge tone="primary" className="ml-auto">
              <Check className="size-3" /> Active
            </Badge>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <OmarchyAccentOption logoAccentActive={logoAccentActive} overrideNote={overrideNote} />
          {ACCENTS.map((accent) => (
            <Hint key={accent.id} label={`${accent.label}${overrideNote}`}>
              <button
                type="button"
                aria-label={`Accent: ${accent.label}`}
                onClick={() => settings.setAccent(accent.id)}
                className={cn(
                  'flex size-8 items-center justify-center rounded-full transition-transform hover:scale-110',
                  logoAccentActive && 'opacity-60',
                  settings.accent === accent.id &&
                    'ring-2 ring-foreground/70 ring-offset-2 ring-offset-background',
                )}
                style={{ background: accent.color }}
              >
                {settings.accent === accent.id && <Check className="size-4 text-white drop-shadow" />}
              </button>
            </Hint>
          ))}

          {settings.customAccents.map((color) => (
            <div key={color} className="group relative">
              <Hint label={`Custom: ${color.toUpperCase()}${overrideNote}`}>
                <button
                  type="button"
                  aria-label={`Custom accent: ${color}`}
                  onClick={() => settings.setAccent(color)}
                  className={cn(
                    'flex size-8 items-center justify-center rounded-full transition-transform hover:scale-110',
                    logoAccentActive && 'opacity-60',
                    settings.accent === color &&
                      'ring-2 ring-foreground/70 ring-offset-2 ring-offset-background',
                  )}
                  style={{ background: color }}
                >
                  {settings.accent === color && <Check className="size-4 text-white drop-shadow" />}
                </button>
              </Hint>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  settings.removeCustomAccent(color);
                }}
                aria-label={`Remove accent ${color}`}
                className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-surface-raised text-muted opacity-0 shadow transition-opacity hover:text-danger group-hover:opacity-100"
              >
                <X className="size-2.5" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <div className="relative">
            <button
              type="button"
              onClick={() => colorInputRef.current?.click()}
              className="flex size-7 items-center justify-center rounded-md border border-border-subtle shadow-sm transition-transform hover:scale-105"
              style={{
                backgroundColor:
                  customHexDraft.startsWith('#') && customHexDraft.length >= 4
                    ? customHexDraft
                    : '#8C15F9',
              }}
              title="Open color picker"
              aria-label="Open color picker"
            />
            <input
              ref={colorInputRef}
              type="color"
              value={
                customHexDraft.startsWith('#') && customHexDraft.length === 7
                  ? customHexDraft
                  : '#8C15F9'
              }
              onChange={(e) => {
                const col = e.target.value.toLowerCase();
                setCustomHexDraft(col);
                settings.addCustomAccent(col);
              }}
              className="sr-only"
              aria-label="Custom color picker"
            />
          </div>
          <Input
            className="h-7 w-28 font-mono text-xs"
            placeholder="#8C15F9"
            value={customHexDraft}
            onChange={(e) => setCustomHexDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddCustom();
            }}
          />
          <Button
            size="sm"
            variant="secondary"
            className="h-7 px-2.5 text-xs"
            onClick={() => handleAddCustom()}
          >
            Add
          </Button>
        </div>

        <div className="border-t border-border-subtle pt-2.5">
          <div className="flex items-center justify-between gap-4 py-1">
            <div className="flex min-w-0 flex-col">
              <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                <span className="truncate">{repo ? `Use ${repo.name}'s logo accent` : 'Use logo accent'}</span>
                {repo && (
                  <Badge tone={overridden ? 'primary' : 'neutral'}>
                    {overridden ? 'Overridden' : 'Inherited'}
                  </Badge>
                )}
              </span>
              <span className="text-xs leading-relaxed text-faint">
                {repo
                  ? overridden
                    ? 'Overridden for this repository — other repositories follow the default.'
                    : 'Inherited from the default setting.'
                  : 'The default for repositories without their own setting.'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {repo && overridden && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => settings.setRepoLogoAccentLock(repo.path, null)}
                >
                  Reset to default
                </Button>
              )}
              <Switch
                checked={lockOn}
                aria-label={repo ? `Use ${repo.name}'s logo accent` : 'Use logo accent'}
                onCheckedChange={(on) =>
                  repo
                    ? settings.setRepoLogoAccentLock(repo.path, on === true)
                    : settings.setLogoAccentLock(on === true)
                }
              />
            </div>
          </div>
        </div>
      </div>
    </SettingCard>
  );
}

const UI_SWATCHES: Array<{ label: string; css: string }> = [
  { label: 'Primary', css: 'hsl(var(--primary))' },
  { label: 'Success', css: 'hsl(var(--success))' },
  { label: 'Info', css: 'hsl(var(--info))' },
  { label: 'Warning', css: 'hsl(var(--warning))' },
  { label: 'Danger', css: 'hsl(var(--danger))' },
  { label: 'Muted', css: 'hsl(var(--muted-foreground))' },
];

function GraphColorsCard() {
  const settings = useSettings();
  const repo = useRepo((s) => s.repo);
  const logos = useProjects((s) => s.logos);
  const base = themeBase(settings.theme);
  const repoPath = repo?.path ?? null;
  const hasLogo = repoPath ? Boolean(logoFromMap(logos, repoPath)) : false;
  const activeColors = shiftGraphColors(
    resolveGraphColors(settings.graphPreset, base, settings.projectGraphPalette),
    settings.graphHueShift,
  );

  return (
    <SettingCard
      title="Git graph colors"
      description="Lane colors for the commit graph. Presets are tuned for dark and light themes; every preset rotates per worktree, and project colors follow the logo."
    >
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {GRAPH_PRESETS.map((preset) => {
            const isActive = settings.graphPreset === preset.id;
            const dots =
              preset.id === 'project' && settings.projectGraphPalette
                ? settings.projectGraphPalette
                : base === 'light'
                  ? preset.light
                  : preset.dark;
            const needsLogo = preset.id === 'project' && !hasLogo;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => settings.setGraphPreset(preset.id)}
                aria-label={`Graph colors: ${preset.label}`}
                title={needsLogo ? 'Open a repository with a project logo to extract its palette' : preset.description}
                className={cn(
                  'flex flex-col gap-2 rounded-lg border p-2.5 text-left transition-colors',
                  isActive
                    ? 'border-primary ring-1 ring-primary'
                    : 'border-border-subtle hover:border-border',
                )}
              >
                <span className="flex items-center gap-1">
                  {dots.slice(0, 6).map((color) => (
                    <span
                      key={color}
                      className="size-4 rounded-full border border-black/10"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className="flex items-center justify-between gap-1">
                  <span className={cn('text-xs', isActive ? 'font-medium text-primary' : 'text-muted')}>
                    {preset.label}
                  </span>
                  {isActive && <Check className="size-3.5 shrink-0 text-primary" />}
                </span>
                {needsLogo && (
                  <span className="text-[11px] leading-tight text-faint">
                    {repo ? 'No logo on this repo yet' : 'Needs a project logo'}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <Field
          label={`Hue rotation (${settings.graphHueShift > 0 ? '+' : ''}${settings.graphHueShift}°)`}
        >
          <div className="flex items-center gap-2">
            <input
              type="range"
              aria-label="Graph hue rotation"
              min={GRAPH_HUE_SHIFT_MIN}
              max={GRAPH_HUE_SHIFT_MAX}
              step={1}
              value={settings.graphHueShift}
              onChange={(e) => settings.setGraphHueShift(Number(e.target.value))}
              className="w-full accent-primary"
            />
            <button
              type="button"
              disabled={settings.graphHueShift === 0}
              onClick={() => settings.setGraphHueShift(0)}
              className="shrink-0 rounded-md border border-border-subtle px-2 py-1 text-xs text-muted transition-colors hover:border-border disabled:opacity-40"
            >
              Reset
            </button>
          </div>
        </Field>

        <div className="flex flex-col gap-1.5 rounded-md border border-border-subtle bg-surface-raised/40 p-2.5">
          <span className="text-[11px] font-medium text-muted">Preview</span>
          <span className="flex items-center gap-1">
            {activeColors.map((color, i) => (
              <span
                key={`${color}-${i}`}
                className="h-6 w-2 rounded-full"
                style={{ backgroundColor: color }}
              />
            ))}
            <span className="ml-2 flex items-center gap-1">
              {UI_SWATCHES.map((swatch) => (
                <Hint key={swatch.label} label={swatch.label}>
                  <span
                    className="size-4 rounded-full border border-black/10"
                    style={{ backgroundColor: swatch.css }}
                  />
                </Hint>
              ))}
            </span>
          </span>
          <span className="text-[11px] leading-relaxed text-faint">
            Lanes on the left keep their meaning against buttons, status and diff colors on the right.
          </span>
        </div>
      </div>
    </SettingCard>
  );
}

const INTERFACE_FONT_PRESETS: Array<{ label: string; font: string }> = [
  { label: 'Default', font: DEFAULT_INTERFACE_FONT },
  { label: 'Inter', font: "'Inter Variable', 'Inter', system-ui, sans-serif" },
  { label: 'Mono', font: "'JetBrains Mono', ui-monospace, 'SF Mono', Menlo, monospace" },
  { label: 'System', font: 'system-ui, -apple-system, sans-serif' },
];

function InterfaceFontCard() {
  const settings = useSettings();
  const isDefault =
    settings.interfaceFont === DEFAULT_INTERFACE_FONT &&
    settings.interfaceFontSize === INTERFACE_FONT_SIZE_DEFAULT;

  return (
    <SettingCard
      title="Interface font"
      description="Font family and size for the app interface"
      action={
        !isDefault ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              settings.setInterfaceFont(DEFAULT_INTERFACE_FONT);
              settings.setInterfaceFontSize(INTERFACE_FONT_SIZE_DEFAULT);
            }}
          >
            Reset
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {INTERFACE_FONT_PRESETS.map((preset) => {
            const isActive = settings.interfaceFont === preset.font;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => settings.setInterfaceFont(preset.font)}
                style={{ fontFamily: preset.font }}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs transition-colors',
                  isActive
                    ? 'bg-primary font-medium text-primary-foreground'
                    : 'bg-surface-raised text-muted hover:bg-surface-overlay hover:text-foreground',
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <Field label="Font family">
          <Input
            value={settings.interfaceFont}
            onChange={(e) => settings.setInterfaceFont(e.target.value)}
            placeholder={DEFAULT_INTERFACE_FONT}
            className="font-mono text-xs"
          />
        </Field>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-medium text-muted">Font size</span>
          <div className="flex items-center gap-1">
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label="Decrease interface font size"
              disabled={settings.interfaceFontSize <= INTERFACE_FONT_SIZE_MIN}
              onClick={() => settings.setInterfaceFontSize(settings.interfaceFontSize - 1)}
            >
              <Minus className="size-3.5" />
            </Button>
            <span className="w-14 text-center font-mono text-xs text-muted">
              {settings.interfaceFontSize}px
            </span>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label="Increase interface font size"
              disabled={settings.interfaceFontSize >= INTERFACE_FONT_SIZE_MAX}
              onClick={() => settings.setInterfaceFontSize(settings.interfaceFontSize + 1)}
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        </div>
        <input
          type="range"
          aria-label="Interface font size"
          min={INTERFACE_FONT_SIZE_MIN}
          max={INTERFACE_FONT_SIZE_MAX}
          step={1}
          value={settings.interfaceFontSize}
          onChange={(e) => settings.setInterfaceFontSize(Number(e.target.value))}
          className="w-full accent-primary"
        />

        <div
          className="rounded-md border border-border-subtle bg-surface p-2.5 text-foreground"
          style={{
            fontFamily: settings.interfaceFont || DEFAULT_INTERFACE_FONT,
            fontSize: settings.interfaceFontSize,
          }}
        >
          <span className="text-muted">Preview: </span>
          <span>Branches, commits and diffs in your typeface</span>
        </div>
      </div>
    </SettingCard>
  );
}

const TERMINAL_FONT_PRESETS: Array<{ label: string; font: string }> = [
  { label: 'JetBrains Mono', font: "'JetBrains Mono', monospace" },
  { label: 'Iosevka', font: "'Iosevka', monospace" },
  { label: 'Fira Code', font: "'Fira Code', monospace" },
  { label: 'Cascadia Code', font: "'Cascadia Code', monospace" },
  { label: 'SF Mono', font: "'SF Mono', monospace" },
  { label: 'Menlo', font: "'Menlo', monospace" },
  { label: 'Consolas', font: "'Consolas', monospace" },
];

function TerminalFontCard() {
  const settings = useSettings();

  return (
    <SettingCard
      title="Terminal font"
      description="Monospace font for the terminal, diffs, the editor, hashes and paths"
      action={
        settings.terminalFont !== DEFAULT_TERMINAL_FONT ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => settings.setTerminalFont(DEFAULT_TERMINAL_FONT)}
          >
            Reset
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {TERMINAL_FONT_PRESETS.map((preset) => {
            const isActive = settings.terminalFont === preset.font;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => settings.setTerminalFont(preset.font)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs transition-colors',
                  isActive
                    ? 'bg-primary text-primary-foreground font-medium'
                    : 'bg-surface-raised text-muted hover:bg-surface-overlay hover:text-foreground',
                )}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <Field label="Font family">
          <Input
            value={settings.terminalFont}
            onChange={(e) => settings.setTerminalFont(e.target.value)}
            placeholder="'JetBrains Mono', monospace"
            className="font-mono text-xs"
          />
        </Field>

        <div
          className="rounded-md border border-border-subtle bg-surface p-2.5 text-xs text-foreground"
          style={{ fontFamily: settings.terminalFont || DEFAULT_TERMINAL_FONT }}
        >
          <span className="text-muted">Preview: </span>
          <span>git commit -m "feat: dark magic themes" · 0123456789 != === =&gt;</span>
        </div>
      </div>
    </SettingCard>
  );
}

function OmarchyWallpaperCard() {
  const settings = useSettings();
  const available = useOmarchyAvailable();
  return (
    <SettingCard
      settingId="omarchy-wallpaper"
      title="Omarchy wallpaper"
      description="While the Omarchy theme is selected, mirror wallpapers from your live Omarchy theme folder into both terminals. Re-applies automatically when your Omarchy theme or background changes."
    >
      <SettingRow
        title="Mirror wallpapers into terminal"
        description={
          available
            ? 'Picks up to two wallpapers from the current Omarchy theme folder — the dock terminal follows your live desktop background, the agent terminal gets the next one. Applies with 20px blur, overriding the wallpaper images below.'
            : 'Omarchy was not detected on this machine.'
        }
        control={
          <Checkbox
            checked={settings.omarchyWallpaperMirror}
            disabled={!available}
            onCheckedChange={(checked) => {
              if (checked === true) void enableOmarchyWallpaperMirror();
              else disableOmarchyWallpaperMirror();
            }}
          />
        }
      />
    </SettingCard>
  );
}

function TerminalWallpaperCard({ variant }: { variant: 'dock' | 'agent' }) {
  const settings = useSettings();
  const [busy, setBusy] = useState(false);
  const isAgent = variant === 'agent';
  const wallpaperUrl = isAgent ? settings.agentTerminalWallpaperDataUrl : settings.terminalWallpaperDataUrl;
  const opacity = isAgent ? settings.agentTerminalWallpaperOpacity : settings.terminalWallpaperOpacity;
  const blurPx = isAgent ? settings.agentTerminalWallpaperBlurPx : settings.terminalWallpaperBlurPx;
  const hasWallpaper = wallpaperUrl.trim().length > 0;
  const mirrored = settings.omarchyWallpaperMirror && settings.theme === 'omarchy';

  const pickImage = async () => {
    setBusy(true);
    try {
      const path = await pickFile('Choose terminal wallpaper image');
      if (!path) return;
      const dataUrl = await ipc.imageDataUrl(path);
      if (isAgent) settings.setAgentTerminalWallpaperDataUrl(dataUrl);
      else settings.setTerminalWallpaperDataUrl(dataUrl);
    } catch (error) {
      failToast('Wallpaper', error);
    } finally {
      setBusy(false);
    }
  };

  const clear = () => {
    if (isAgent) {
      settings.setAgentTerminalWallpaperDataUrl('');
      settings.setAgentTerminalWallpaperOpacity(TERMINAL_WALLPAPER_OPACITY_DEFAULT);
      settings.setAgentTerminalWallpaperBlurPx(0);
    } else {
      settings.setTerminalWallpaperDataUrl('');
      settings.setTerminalWallpaperOpacity(TERMINAL_WALLPAPER_OPACITY_DEFAULT);
      settings.setTerminalWallpaperBlurPx(0);
    }
  };

  const setOpacity = (v: number) =>
    isAgent ? settings.setAgentTerminalWallpaperOpacity(v) : settings.setTerminalWallpaperOpacity(v);
  const setBlur = (v: number) =>
    isAgent ? settings.setAgentTerminalWallpaperBlurPx(v) : settings.setTerminalWallpaperBlurPx(v);

  return (
    <SettingCard
      title={isAgent ? 'Agent terminal wallpaper' : 'Terminal wallpaper'}
      description={
        isAgent
          ? 'Background image behind the Agents terminal. Separate from the dock terminal. Lower opacity or raise blur to keep text readable.'
          : 'Background image behind the repository terminal (bottom dock). Lower opacity or raise blur to keep text readable.'
      }
      action={
        hasWallpaper ? (
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear
          </Button>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void pickImage()}>
            {busy ? <Spinner /> : <ImagePlus className="size-3.5" />}
            {busy ? 'Loading…' : 'Choose image…'}
          </Button>
          {hasWallpaper && (
            <span className="text-[11px] text-muted">
              {mirrored ? 'Mirrored from Omarchy' : 'Stored in settings (data URL)'}
            </span>
          )}
        </div>

        <div
          className={cn(
            'relative overflow-hidden rounded-md border border-border-subtle',
            !hasWallpaper && 'opacity-50',
          )}
        >
          {hasWallpaper && (
            <div
              className="absolute inset-0 bg-cover bg-center bg-no-repeat"
              style={{
                backgroundImage: `url(${JSON.stringify(wallpaperUrl)})`,
                opacity,
                filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
                transform: blurPx > 0 ? 'scale(1.06)' : undefined,
              }}
            />
          )}
          <div
            className={cn(
              'relative z-10 min-h-[4.5rem] bg-surface p-3 font-mono text-xs',
              hasWallpaper && 'bg-surface/55',
            )}
          >
            <span className="text-muted">Preview </span>
            <span className="text-foreground">$ git status</span>
          </div>
        </div>

        <Field label={`Wallpaper opacity (${Math.round(opacity * 100)}%)`}>
          <input
            type="range"
            min={5}
            max={100}
            step={1}
            value={Math.round(opacity * 100)}
            disabled={!hasWallpaper}
            onChange={(e) => setOpacity(Number(e.target.value) / 100)}
            className="w-full accent-primary"
          />
        </Field>

        <Field label={`Wallpaper blur (${blurPx}px)`}>
          <input
            type="range"
            min={0}
            max={TERMINAL_WALLPAPER_MAX_BLUR_PX}
            step={1}
            value={blurPx}
            disabled={!hasWallpaper}
            onChange={(e) => setBlur(Number(e.target.value))}
            className="w-full accent-primary"
          />
        </Field>
      </div>
    </SettingCard>
  );
}

function WorktreeLocationCard() {
  const worktreeRoot = useSettings((s) => s.worktreeRoot);
  const setWorktreeRoot = useSettings((s) => s.setWorktreeRoot);
  const [draft, setDraft] = useState(worktreeRoot ?? '');
  useEffect(() => setDraft(worktreeRoot ?? ''), [worktreeRoot]);
  return (
    <SettingCard
      settingId="worktree-root"
      title="Worktrees location"
      description="Parent folder for new worktrees. Each repository gets its own folder inside. Empty means beside the repository."
      action={
        <Button
          size="sm"
          disabled={(draft.trim() || '') === (worktreeRoot ?? '')}
          onClick={() => setWorktreeRoot(draft.trim() ? draft.trim() : null)}
        >
          Save
        </Button>
      }
    >
      <div className="flex gap-2">
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="e.g. ~/worktrees"
          className="font-mono text-xs"
        />
        <Hint label="Browse for a folder">
          <Button
            variant="secondary"
            size="icon"
            aria-label="Browse for worktrees location"
            onClick={async () => {
              const { pickDirectory } = await import('@/core/ipc');
              const dir = await pickDirectory('Choose the default worktrees folder');
              if (dir) setDraft(dir);
            }}
          >
            <FolderOpen />
          </Button>
        </Hint>
      </div>
      {worktreeRoot && (
        <button
          className="mt-1 self-start text-[11px] text-faint hover:text-foreground"
          onClick={() => {
            setDraft('');
            setWorktreeRoot(null);
          }}
        >
          Reset to beside the repository
        </button>
      )}
    </SettingCard>
  );
}

function WorktreeSetupScriptCard() {
  const script = useSettings((s) => s.worktreeSetupScript);
  const setScript = useSettings((s) => s.setWorktreeSetupScript);
  const [draft, setDraft] = useState(script);
  const [testing, setTesting] = useState(false);
  const openRepo = useRepo((s) => s.repo);
  const picked = useSettingsPickedRepo();
  useEffect(() => setDraft(script), [script]);
  const dirty = draft !== script;
  const runNow = async () => {
    const testPath = openRepo?.path ?? picked?.path ?? null;
    if (!testPath) {
      toast.info('Open a repository to test the script — it runs with the repo as the working folder.');
      return;
    }
    const value = draft.trim();
    if (!value) return;
    setTesting(true);
    try {
      const output = await ipc.worktreeRunSetup(testPath, value);
      toast.success('Setup script finished', { description: output.trim().slice(0, 300) || value });
    } catch (error) {
      failToast('Setup', error);
    } finally {
      setTesting(false);
    }
  };
  return (
    <SettingCard
      title="Setup script"
      description="Runs inside every new worktree right after creation (GITMOIRE_WORKTREE is set). Use it for pnpm install, toolchains, or secrets."
      action={
        <span className="flex gap-2">
          <Button variant="secondary" size="sm" disabled={!draft.trim() || testing} onClick={() => void runNow()}>
            {testing ? <Spinner /> : null} Test on current repo
          </Button>
          <Button size="sm" disabled={!dirty} onClick={() => setScript(draft)}>
            Save
          </Button>
        </span>
      }
    >
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={'e.g. pnpm install\ncp ../.env .env'}
        rows={3}
        className="font-mono text-xs"
      />
      <p className="text-[11px] leading-relaxed text-faint">
        Runs with sh -c (cmd /C on Windows). A failure keeps the worktree and shows the output so you can rerun it manually.
      </p>
    </SettingCard>
  );
}

function WorktreeSetupScriptOverrideCard() {
  const picked = useSettingsPickedRepo();
  const openRepo = useRepo((s) => s.repo);
  const mainPath = picked?.path ?? openRepo?.mainPath ?? openRepo?.path ?? null;
  const repoName = picked?.name ?? openRepo?.name ?? null;
  const globalScript = useSettings((s) => s.worktreeSetupScript);
  const override = useSettings((s) =>
    mainPath ? (s.worktreeSetupScripts[mainPath] ?? null) : null,
  );
  const setOverride = useSettings((s) => s.setWorktreeSetupScriptForRepo);
  const [draft, setDraft] = useState(override ?? '');
  useEffect(() => setDraft(override ?? ''), [override, mainPath]);
  if (!mainPath) {
    return (
      <SettingCard
        settingId="worktree-setup-repo"
        title="This repository's setup script"
        description="Open a repository to set a setup script just for it. Linked worktrees inherit the owning repository's hook."
      />
    );
  }
  const dirty = draft !== (override ?? '');
  const save = () => {
    const value = draft.trim();
    setOverride(mainPath, value ? draft : null);
  };
  return (
    <SettingCard
      settingId="worktree-setup-repo"
      title="This repository's setup script"
      description={`Overrides the global setup script for ${repoName ?? 'this repository'}. Linked worktrees inherit this hook by the owning repository's path.`}
      action={
        <span className="flex gap-2">
          {override !== null && (
            <Button variant="secondary" size="sm" onClick={() => setOverride(mainPath, null)}>
              Use global
            </Button>
          )}
          <Button size="sm" disabled={!dirty} onClick={save}>
            Save
          </Button>
        </span>
      }
    >
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={
          globalScript.trim()
            ? `Global script runs:\n${globalScript.trim().slice(0, 160)}`
            : 'e.g. pnpm install\nEmpty means the global script runs.'
        }
        rows={3}
        className="font-mono text-xs"
      />
      <p className="text-[11px] leading-relaxed text-faint">
        Keyed by the owning repository path, so deleting a worktree never orphans it. Scripts
        reference the environment and never embed secrets.
      </p>
    </SettingCard>
  );
}

function WorktreeManageCard() {
  const picked = useSettingsPickedRepo();
  const openRepo = useRepo((s) => s.repo);
  const worktrees = useRepo((s) => s.worktrees);
  const status = useRepo((s) => s.status);
  const refresh = useRepo((s) => s.refresh);
  const openDialog = useUi((s) => s.openDialog);
  const path = picked?.path ?? '';
  const isOpenRepo = Boolean(openRepo && picked && openRepo.path === picked.path);
  const activeWorktrees = isOpenRepo ? worktrees : [];
  const activeStatus = isOpenRepo ? status : null;
  const linked = activeWorktrees.filter((w) => !w.isMain);
  const remove = async (name: string, wtPath: string, isCurrent: boolean, isMissing: boolean, dirty: boolean) => {
    if (isMissing) {
      try {
        await ipc.worktreeRemove(path, name, false);
        toast.success(`Forgot ${name}`);
        await refresh();
      } catch (error) {
        failToast('Forget', error);
      }
      return;
    }
    const ok = await confirmDialog({
      title: `Remove worktree "${name}"?`,
      description: dirty
        ? 'This folder has uncommitted changes. Removing it deletes the folder and everything in it.'
        : 'The folder is deleted. The branch and its commits stay unless you delete the branch too.',
      path: wtPath,
      confirmLabel: dirty ? 'Delete changes and remove' : 'Remove worktree',
      destructive: true,
    });
    if (!ok) return;
    try {
      if (isCurrent) {
        const main = activeWorktrees.find((w) => w.isMain);
        if (main) {
          await useRepo.getState().open(main.path);
          useUi.getState().closeRepoTab(wtPath);
        }
      }
      await ipc.worktreeRemove(isCurrent ? (activeWorktrees.find((w) => w.isMain)?.path ?? path) : path, name, dirty);
      toast.success(`Removed worktree ${name}`);
      await useRepo.getState().refresh();
    } catch (error) {
      failToast('Remove', error);
    }
  };
  const removeBranch = async (branch: string) => {
    const ok = await confirmDialog({
      title: `Delete branch "${branch}"?`,
      description: 'Worktree folders stay. Commits on this branch become unreachable unless merged.',
      confirmLabel: 'Delete branch',
      destructive: true,
    });
    if (!ok) return;
    try {
      await ipc.deleteBranch(path, branch, false);
      toast.success(`Deleted branch ${branch}`);
      await refresh();
    } catch (error) {
      failToast('Delete', error);
    }
  };
  if (!picked) {
    return (
      <SettingCard title="Worktrees" description="Pick a repository to manage its linked worktrees." />
    );
  }
  if (!isOpenRepo) {
    return (
      <SettingCard
        title="Worktrees"
        description={`Open ${picked.name} to inspect and remove linked worktrees from here.`}
      />
    );
  }
  return (
    <SettingCard
      title="Worktrees"
      description={`${linked.length} linked worktree${linked.length === 1 ? '' : 's'} in ${picked.name}. Deleting a branch never deletes the folder.`}
      action={
        <Button variant="secondary" size="sm" onClick={() => openDialog('manageWorktrees')}>
          Manage…
        </Button>
      }
    >
      <div className="flex flex-col gap-1.5">
        {linked.length === 0 && (
          <p className="rounded-md border border-dashed border-border-subtle px-3 py-2.5 text-xs text-faint">
            No linked worktrees yet.
          </p>
        )}
        {linked.map((wt) => {
          const dirty = wt.isCurrent ? (activeStatus?.files.length ?? 0) > 0 : wt.isDirty === true;
          return (
            <div key={wt.path} className="flex items-center gap-2 rounded-md border border-border-subtle px-2.5 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-foreground">{wt.displayName}</span>
                <span className="block truncate font-mono text-[10px] text-faint">
                  {wt.branch ?? (wt.isDetached ? `detached @ ${wt.headOid?.slice(0, 8) ?? '?'}` : 'no branch')} · {wt.path}
                </span>
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void remove(wt.name, wt.path, wt.isCurrent, wt.isMissing, dirty)}
              >
                <Trash2 className="size-3.5 text-danger" /> {wt.isMissing ? 'Forget' : 'Remove'}
              </Button>
              {wt.branch && !wt.isDetached && (
                <Button variant="ghost" size="sm" onClick={() => void removeBranch(wt.branch as string)}>
                  Delete branch
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </SettingCard>
  );
}

function StartupCard() {
  const startupTarget = useSettings((s) => s.startupTarget);
  const setStartupTarget = useSettings((s) => s.setStartupTarget);
  return (
    <SettingCard
      title="Startup"
      description="What gitmoire shows when it opens."
      action={
        <Select
          value={startupTarget}
          onValueChange={(value) => setStartupTarget(value as StartupTarget)}
        >
          <SelectTrigger className="h-8 w-52">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STARTUP_TARGETS.map((target) => (
              <SelectItem key={target.id} value={target.id}>
                {target.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
}

function ProjectLogoCard({ onOpenPicker }: { onOpenPicker: () => void }) {
  const picked = useSettingsPickedRepo();
  const logos = useProjects((s) => s.logos);
  const clearLogo = useProjects((s) => s.clearLogo);
  const repoPath = picked?.path ?? null;
  const logo = repoPath ? logoFromMap(logos, repoPath) : undefined;
  return (
    <SettingCard
      title="Project logo"
      description="Shown as a backdrop in the commit graph. Set per repository."
      action={
        <div className="flex items-center gap-2">
          {logo && repoPath && (
            <Button variant="ghost" size="sm" onClick={() => void clearLogo(repoPath)}>
              <Trash2 className="size-3.5" /> Remove
            </Button>
          )}
          <Button variant="secondary" size="sm" disabled={!repoPath} onClick={onOpenPicker}>
            <ImagePlus className="size-3.5" /> {logo ? 'Change…' : 'Set logo…'}
          </Button>
        </div>
      }
    >
      {logo ? (
        <div className="flex items-center gap-3">
          <img src={logo} alt="" className="size-12 rounded-md border border-border object-contain" />
          <p className="text-xs text-muted">
            Current logo for <span className="font-medium text-foreground">{picked?.name}</span>
          </p>
        </div>
      ) : (
        <p className="text-xs text-faint">
          {picked ? `No logo set for ${picked.name}.` : 'Open a repository to set its logo.'}
        </p>
      )}
    </SettingCard>
  );
}

function GitHubIssuesVisibilityCard() {
  const showIssues = useSettings((s) => s.showIssues);
  const setShowIssues = useSettings((s) => s.setShowIssues);
  const openRepo = useRepo((s) => s.repo);
  const forgeRemote = useForge((s) => s.remote);
  const forgeAccount = useForge((s) => s.hasAccount);
  const viewerLogin = useForge((s) => s.viewerLogin);

  return (
    <SettingCard
      settingId="github-issues"
      title="GitHub issues"
      description={
        openRepo
          ? `Issues assigned to you on ${openRepo.name} appear under Issues in the sidebar, next to Linear. Connect an account in Settings → Wards first.`
          : 'Issues assigned to you on the current repository appear under Issues in the sidebar, next to Linear.'
      }
      action={<Switch checked={showIssues} onCheckedChange={setShowIssues} />}
    >
      <div className="flex flex-col gap-1.5 text-xs text-muted">
        {forgeRemote ? (
          <p className="[overflow-wrap:anywhere]">
            {forgeAccount
              ? `Tracking ${forgeRemote.owner}/${forgeRemote.repo} on ${forgeRemote.host}${viewerLogin ? ` as ${viewerLogin}` : ''}. Only issues assigned to you are highlighted for agents.`
              : `Found ${forgeRemote.owner}/${forgeRemote.repo} on ${forgeRemote.host} — connect an account in Settings → Wards to load its issues.`}
          </p>
        ) : (
          <p>
            {openRepo
              ? "No issue tracker detected on this repository's remotes yet. Add a GitHub, GitLab, or Bitbucket remote to load its issues."
              : 'Open a repository with a GitHub, GitLab, or Bitbucket remote to load its issues.'}
          </p>
        )}
      </div>
    </SettingCard>
  );
}

function SettingsScopeSwitch({
  scope,
  onScopeChange,
}: {
  scope: SettingsScope;
  onScopeChange: (next: SettingsScope) => void;
}) {
  return (
    <div className="flex rounded-lg border border-border-subtle bg-surface-raised/50 p-0.5">
      {(['global', 'repository'] as const).map((entry) => (
        <button
          key={entry}
          type="button"
          onClick={() => onScopeChange(entry)}
          className={cn(
            'rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors',
            scope === entry ? 'bg-primary text-primary-foreground' : 'text-muted hover:text-foreground',
          )}
        >
          {entry === 'repository' ? 'Repository' : 'Global'}
        </button>
      ))}
    </div>
  );
}

function AgentsRightSidebarCard() {
  const rightSidebarOpen = useAgents((s) => s.rightSidebarOpen);
  const setRightSidebarOpen = useAgents((s) => s.setRightSidebarOpen);
  const sectionSides = useAgents((s) => s.sectionSides);
  const setSectionSide = useAgents((s) => s.setSectionSide);
  const agentsSections = SIDEBAR_SECTIONS_FOR_AGENTS;

  return (
    <SettingCard
      settingId="agents-right-sidebar"
      title="Agents right sidebar"
      description="Show a right sidebar in the Agents view. Drag a section by its grip to reorder it or move it between the left and right sidebars, or right-click its header."
      action={
        <Switch checked={rightSidebarOpen} onCheckedChange={setRightSidebarOpen} aria-label="Show right sidebar in Agents view" />
      }
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {agentsSections.map((section) => {
          const onRight = sectionSides[section.id] === 'right';
          return (
            <label
              key={section.id}
              className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-surface-raised/40 px-3 py-2 text-xs transition-colors hover:border-muted hover:bg-surface-raised"
            >
              <span className="font-medium text-foreground">{section.title}</span>
              <span className="flex items-center gap-2 text-faint">
                <span>{onRight ? 'Right' : 'Left'}</span>
                <Switch
                  checked={onRight}
                  onCheckedChange={(checked) => setSectionSide(section.id, checked ? 'right' : 'left')}
                  aria-label={`${section.title} in right sidebar`}
                />
              </span>
            </label>
          );
        })}
      </div>
    </SettingCard>
  );
}

function SidebarElementsCard() {
  const sidebarElements = useUi((s) => s.sidebarElements);
  const setSidebarElement = useUi((s) => s.setSidebarElement);
  const resetSidebarElements = useUi((s) => s.resetSidebarElements);
  const resetSidebarSectionOrder = useUi((s) => s.resetSidebarSectionOrder);

  return (
    <SettingCard
      title="Sidebar elements"
      description="Choose which elements and sections are shown in the left sidebar."
      action={
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            resetSidebarElements();
            resetSidebarSectionOrder();
          }}
        >
          <RotateCcw className="size-3.5" /> Reset to defaults
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(Object.keys(DEFAULT_SIDEBAR_ELEMENTS) as (keyof SidebarElementsVisibility)[]).map((key) => (
          <label
            key={key}
            className="flex cursor-pointer items-center justify-between rounded-lg border border-border bg-surface-raised/40 px-3 py-2 text-xs transition-colors hover:border-muted hover:bg-surface-raised"
          >
            <span className="font-medium text-foreground">{SIDEBAR_ELEMENT_LABELS[key]}</span>
            <Switch
              checked={sidebarElements[key]}
              onCheckedChange={(checked) => setSidebarElement(key, checked)}
            />
          </label>
        ))}
      </div>
    </SettingCard>
  );
}

export function SettingsDialog() {
  const repo = useRepo((s) => s.repo);
  const recents = useRepo((s) => s.recents);
  const { dialog, dialogContext, closeDialog } = useUi();
  const open = dialog === 'settings';
  const settings = useSettings();
  const aiStatus = settings.aiStatus;

  const [settingsScope, setSettingsScope] = useState<SettingsScope>('global');
  const [pickedRepoPath, setPickedRepoPath] = useState<string | null>(null);
  const [section, setSection] = useState<SectionId>('appearance');
  const [logoPickerOpen, setLogoPickerOpen] = useState(false);
  const [gitName, setGitName] = useState('');
  const [gitEmail, setGitEmail] = useState('');
  const [testing, setTesting] = useState(false);
  const [profileLabel, setProfileLabel] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileEmail, setProfileEmail] = useState('');
  const [hostAccounts, setHostAccounts] = useState<HostingAccount[]>([]);
  const [addingProfile, setAddingProfile] = useState(false);
  const [settingsQuery, setSettingsQuery] = useState('');
  const [flashHitId, setFlashHitId] = useState<string | null>(null);
  const settingsSearchRef = useRef<HTMLInputElement>(null);
  const allSettingHits = useMemo(() => filterSettingHits(settingsQuery), [settingsQuery]);
  const settingHits = useMemo(
    () => filterSettingHits(settingsQuery, { scope: settingsScope }),
    [settingsQuery, settingsScope],
  );
  const repoOptions = useMemo(() => {
    const map = new Map<string, SettingsPickedRepo>();
    if (repo?.path) map.set(repo.path, { path: repo.path, name: repo.name });
    for (const recent of recents) {
      if (!map.has(recent.path)) map.set(recent.path, { path: recent.path, name: recent.name });
    }
    return [...map.values()];
  }, [repo, recents]);
  const pickedRepo = useMemo(
    () => (pickedRepoPath ? (repoOptions.find((entry) => entry.path === pickedRepoPath) ?? null) : null),
    [pickedRepoPath, repoOptions],
  );
  const scopedSectionIds = useMemo(() => new Set(sectionsForScope(settingsScope)), [settingsScope]);
  const visibleSections = useMemo(() => {
    const query = settingsQuery.trim();
    const base = SECTIONS.filter((entry) => scopedSectionIds.has(entry.id));
    if (!query) return base;
    const allowed = new Set(settingHits.map((hit) => hit.section));
    return base.filter((entry) => allowed.has(entry.id));
  }, [scopedSectionIds, settingHits, settingsQuery]);

  useEffect(() => {
    if (!open) {
      setSettingsQuery('');
      setFlashHitId(null);
      return;
    }
    if (
      dialogContext &&
      typeof dialogContext === 'object' &&
      'focusSearch' in dialogContext &&
      dialogContext.focusSearch
    ) {
      requestAnimationFrame(() => settingsSearchRef.current?.focus());
    }
  }, [open, dialogContext]);

  useEffect(() => {
    if (!flashHitId) return;
    const timer = window.setTimeout(() => setFlashHitId(null), 1500);
    return () => window.clearTimeout(timer);
  }, [flashHitId]);

  useEffect(() => {
    if (!open || settingsQuery.trim().length === 0) return;
    if (visibleSections.some((entry) => entry.id === section)) return;
    if (visibleSections[0]) setSection(visibleSections[0].id);
  }, [open, section, settingsQuery, visibleSections]);

  useEffect(() => {
    if (!open) return;
    const allowed = sectionsForScope(settingsScope);
    if (!allowed.includes(section)) {
      setSection(firstSectionForScope(settingsScope));
    }
  }, [open, section, settingsScope]);

  useEffect(() => {
    if (!open) return;
    if (pickedRepoPath && repoOptions.some((entry) => entry.path === pickedRepoPath)) return;
    setPickedRepoPath(repo?.path ?? repoOptions[0]?.path ?? null);
  }, [open, pickedRepoPath, repo, repoOptions]);

  const jumpToFirstSettingHit = () => {
    const first = allSettingHits[0];
    if (!first) return;
    const hitScope = scopeForSearchHit(first);
    if (hitScope !== settingsScope) setSettingsScope(hitScope);
    setSection(first.section as SectionId);
    setFlashHitId(first.id);
    requestAnimationFrame(() => {
      document.querySelector(`[data-setting-id="${first.id}"]`)?.scrollIntoView({ block: 'center' });
    });
  };

  useEffect(() => {
    if (!open || settingsScope !== 'repository' || !pickedRepoPath) {
      if (settingsScope === 'repository') {
        setGitName('');
        setGitEmail('');
      }
      return;
    }
    void ipc
      .configGet(pickedRepoPath, 'user.name')
      .then((v) => setGitName(v ?? ''))
      .catch(() => undefined);
    void ipc
      .configGet(pickedRepoPath, 'user.email')
      .then((v) => setGitEmail(v ?? ''))
      .catch(() => undefined);
  }, [open, pickedRepoPath, settingsScope]);

  useEffect(() => {
    if (!open) return;
    void ipc
      .accountList()
      .then(setHostAccounts)
      .catch(() => undefined);
  }, [open, section]);

  const saveIdentity = async () => {
    if (!pickedRepoPath) return;
    try {
      await ipc.configSet(pickedRepoPath, 'user.name', gitName, false);
      await ipc.configSet(pickedRepoPath, 'user.email', gitEmail, false);
      toast.success('Git identity saved');
    } catch (error) {
      failToast('Save', error);
    }
  };

  const applyProfile = async (profile: IdentityProfile) => {
    try {
      if (repo) {
        await applyProfileToRepo(repo.path, profile);
      } else {
        await ipc.configSet(null, 'user.name', profile.name, true);
        await ipc.configSet(null, 'user.email', profile.email, true);
      }
      if (settingsScope === 'repository' && pickedRepoPath === repo?.path) {
        setGitName(profile.name);
        setGitEmail(profile.email);
      }
      toast.success(
        repo
          ? `${repo.name} now uses the "${profile.label}" profile`
          : `Global identity set to "${profile.label}"`,
      );
    } catch (error) {
      failToast('Apply', error);
    }
  };

  const setAccountLinked = (profile: IdentityProfile, account: HostingAccount, linked: boolean) => {
    const accounts = { ...(profile.accounts ?? {}) };
    if (linked) accounts[account.host] = account.username;
    else if (accounts[account.host] === account.username) delete accounts[account.host];
    settings.updateProfile(profile.id, { accounts });
  };
  const sortedAccounts = [...hostAccounts].sort(
    (a, b) => a.host.localeCompare(b.host) || a.username.localeCompare(b.username),
  );

  const addProfile = () => {
    if (!profileLabel.trim() || !profileName.trim() || !profileEmail.trim()) return;
    settings.addProfile({
      label: profileLabel.trim(),
      name: profileName.trim(),
      email: profileEmail.trim(),
    });
    setProfileLabel('');
    setProfileName('');
    setProfileEmail('');
    setAddingProfile(false);
  };
  const removeProfile = async (profile: IdentityProfile) => {
    const ok = await confirmDialog({
      title: `Remove profile "${profile.label}"?`,
      description:
        'Repositories already assigned to it keep the identity written in their config; they just lose the profile link.',
      confirmLabel: 'Remove profile',
      destructive: true,
    });
    if (ok) settings.removeProfile(profile.id);
  };

  const testAi = async () => {
    setTesting(true);
    try {
      const ok = await getAiProvider().ping();
      settings.setAiStatus(ok ? 'ok' : 'fail');
    } catch {
      settings.setAiStatus('fail');
    } finally {
      setTesting(false);
    }
  };
  useEffect(() => {
    if (!open) return;
    if (dialogContext && typeof dialogContext === 'object' && 'section' in dialogContext) {
      const requested = (dialogContext as { section: string }).section;
      const nextSection = (requested === 'linear' ? 'issues' : requested) as SettingsSectionId;
      setSettingsScope(scopeForSectionIntent(nextSection, requested));
      setSection(nextSection as SectionId);
    }
  }, [open, dialogContext]);

  const preset = AI_PROVIDER_PRESETS[settings.ai.provider];
  const active = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0];
  const activeProfile =
    settings.profiles.find((p) => p.email === gitEmail && p.name === gitName) ?? null;

  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (o) return;
        setSettingsQuery('');
        closeDialog();
      }}
    >
      <DialogContent className="h-[min(860px,90%)] max-w-6xl overflow-hidden p-0">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <div className="flex h-full">
          <nav className="flex w-52 shrink-0 flex-col border-r border-border-subtle bg-surface">
            <p className="px-4 pb-2 pt-4 text-xs font-semibold uppercase tracking-wide text-faint">
              Settings
            </p>
            <div className="px-3 pb-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-faint" />
                <Input
                  ref={settingsSearchRef}
                  value={settingsQuery}
                  onChange={(e) => setSettingsQuery(e.target.value)}
                  placeholder="Find a setting…"
                  aria-label="Find a setting"
                  className="h-8 pl-8 text-xs"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      if (settingsQuery.trim()) setSettingsQuery('');
                      else closeDialog();
                      return;
                    }
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      jumpToFirstSettingHit();
                    }
                  }}
                />
              </div>
            </div>
            <div className="flex-1 px-2">
              {visibleSections.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  onClick={() => setSection(id)}
                  className={cn(
                    'mb-0.5 flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors',
                    section === id
                      ? 'bg-primary/10 font-medium text-primary'
                      : 'text-muted hover:bg-surface-raised hover:text-foreground',
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  {label}
                </button>
              ))}
            </div>
            <div className="border-t border-border-subtle px-4 py-3">
              <Button variant="ghost" size="sm" className="mb-2 w-full justify-start px-0" onClick={() => void copyDiagnostics()}>
                Copy diagnostics
              </Button>
              <div className="flex items-center gap-2">
                <Logo size={18} className="text-primary" />
                <span className="text-xs text-faint">gitmoire</span>
              </div>
            </div>
          </nav>

          <div className="flex min-w-0 flex-1 flex-col bg-background">
            <header className="shrink-0 border-b border-border-subtle px-6 pb-4 pt-5">
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <SettingsScopeSwitch scope={settingsScope} onScopeChange={setSettingsScope} />
                {settingsScope === 'repository' && repoOptions.length > 0 && (
                  <div className="min-w-0 flex-1 sm:max-w-xs">
                    <Select value={pickedRepoPath ?? ''} onValueChange={setPickedRepoPath}>
                      <SelectTrigger className="h-8 w-full text-xs">
                        <SelectValue placeholder="Pick a repository" />
                      </SelectTrigger>
                      <SelectContent>
                        {repoOptions.map((entry) => (
                          <SelectItem key={entry.path} value={entry.path} className="text-xs">
                            {entry.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <h2 className="text-base font-semibold">{active.label}</h2>
              <p className="mt-0.5 text-xs text-muted">{active.description}</p>
            </header>
            <SettingsDialogRepoProvider
              value={{
                scope: settingsScope,
                picked: settingsScope === 'repository' ? pickedRepo : null,
              }}
            >
            <div className="min-h-0 flex-1 overflow-y-auto p-6">
              {settingsScope === 'repository' && !pickedRepo ? (
                <SettingEmpty
                  icon={<FolderOpen className="size-4" />}
                  title="Open a repository to edit its settings"
                  description="Pick a recent repository above, or open one from the home screen."
                />
              ) : section === 'appearance' && settingsScope === 'global' ? (
                <div className="flex flex-col gap-4" data-settings-section="appearance">
                  <SettingCard
                    settingId="theme"
                    title="Theme"
                    description="Dark Magic palettes — surfaces and syntax colors follow the theme. Omarchy mirrors your current Omarchy Linux theme and updates when it changes."
                    className={cn(flashHitId === 'theme' && 'ring-2 ring-primary/60')}
                  >
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <OmarchyThemeOption />
                      {THEMES.map((t) => (
                        <button
                          key={t.id}
                          onClick={() => settings.setTheme(t.id)}
                          aria-label={`Theme: ${t.label}`}
                          className={cn(
                            'group flex flex-col overflow-hidden rounded-lg border text-left transition-colors',
                            settings.theme === t.id
                              ? 'border-primary ring-1 ring-primary'
                              : 'border-border hover:border-muted',
                          )}
                        >
                          <span
                            className="flex h-14 flex-col justify-center gap-1.5 px-3"
                            style={{ backgroundColor: t.swatch.bg }}
                          >
                            <span className="flex items-center gap-1">
                              {t.swatch.dots.map((dot) => (
                                <span
                                  key={dot}
                                  className="size-2 rounded-full"
                                  style={{ backgroundColor: dot }}
                                />
                              ))}
                            </span>
                            <span
                              className="h-1.5 w-3/4 rounded-full opacity-60"
                              style={{ backgroundColor: t.swatch.fg }}
                            />
                            <span
                              className="h-1.5 w-1/2 rounded-full opacity-30"
                              style={{ backgroundColor: t.swatch.fg }}
                            />
                          </span>
                          <span
                            className={cn(
                              'flex items-center justify-between px-3 py-1.5 text-xs',
                              settings.theme === t.id ? 'text-primary' : 'text-muted group-hover:text-foreground',
                            )}
                          >
                            {t.label}
                            {t.base === 'dark' ? <Moon className="size-3" /> : <Sun className="size-3" />}
                          </span>
                        </button>
                      ))}
                    </div>
                  </SettingCard>

                  {settings.theme === 'omarchy' && <OmarchyWallpaperCard />}

                  <AccentCard />

                  <GraphColorsCard />

                  <InterfaceFontCard />

                  <TerminalFontCard />

                  <TerminalWallpaperCard variant="dock" />

                  <SettingCard
                    title="Terminal clipboard"
                    description="Ctrl+Shift+C copies the terminal selection, Ctrl+Shift+V pastes the clipboard into the terminal."
                  >
                    <SettingRow
                      title="Copy on select"
                      description="Automatically copy terminal text to the clipboard as soon as it is selected."
                      control={
                        <Switch
                          checked={settings.terminalCopyOnSelect}
                          onCheckedChange={settings.setTerminalCopyOnSelect}
                        />
                      }
                    />
                  </SettingCard>

                  <TerminalWallpaperCard variant="agent" />

                  <SettingCard
                    title="Agent terminal clipboard"
                    description="Same shortcuts as the dock terminal. This section applies only to the Agents screen terminal."
                  >
                    <SettingRow
                      title="Copy from terminal"
                      description="Automatically copy agent terminal text to the clipboard as soon as it is selected."
                      control={
                        <Switch
                          checked={settings.agentTerminalCopyOnSelect}
                          onCheckedChange={settings.setAgentTerminalCopyOnSelect}
                        />
                      }
                    />
                  </SettingCard>

                  <SettingCard
                    title="Zoom"
                    description={
                      <>
                        Also <Kbd>{modKey()}</Kbd> <Kbd>+</Kbd> / <Kbd>{modKey()}</Kbd> <Kbd>−</Kbd> anywhere
                      </>
                    }
                    action={
                      <div className="flex items-center gap-1">
                        <Button
                          variant="secondary"
                          size="icon-sm"
                          aria-label="Zoom out"
                          disabled={settings.zoom <= ZOOM_MIN}
                          onClick={settings.zoomOut}
                        >
                          <Minus className="size-3.5" />
                        </Button>
                        <button
                          className="w-14 text-center font-mono text-xs text-muted hover:text-foreground"
                          title="Reset zoom"
                          onClick={settings.zoomReset}
                        >
                          {Math.round(settings.zoom * 100)}%
                        </button>
                        <Button
                          variant="secondary"
                          size="icon-sm"
                          aria-label="Zoom in"
                          disabled={settings.zoom >= ZOOM_MAX}
                          onClick={settings.zoomIn}
                        >
                          <Plus className="size-3.5" />
                        </Button>
                      </div>
                    }
                  />

                  <SettingCard
                    title="Reduce motion"
                    description="Minimize animations across the app"
                    action={<Switch checked={settings.reduceMotion} onCheckedChange={settings.setReduceMotion} />}
                  />

                  <StartupCard />

                  <SidebarElementsCard />

                  <AgentsRightSidebarCard />
                </div>
              ) : section === 'appearance' && settingsScope === 'repository' ? (
                <div className="flex flex-col gap-4" data-settings-section="appearance">
                  <ProjectLogoCard onOpenPicker={() => setLogoPickerOpen(true)} />
                </div>
              ) : null}

              {section === 'git' && settingsScope === 'global' && (
                <div className="flex flex-col gap-4" data-settings-section="git">
                  <SettingCard
                    settingId="auto-fetch"
                    title="Auto fetch"
                    description="Fetch from the first remote in the background so teammates' commits show up by themselves. Failures stay silent."
                    className={cn(flashHitId === 'auto-fetch' && 'ring-2 ring-primary/60')}
                    action={
                      <Select
                        value={String(settings.autoFetchMinutes)}
                        onValueChange={(v) => settings.setAutoFetchMinutes(Number(v))}
                      >
                        <SelectTrigger className="h-8 w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="0">Off</SelectItem>
                          <SelectItem value="1">Every minute</SelectItem>
                          <SelectItem value="5">Every 5 minutes</SelectItem>
                          <SelectItem value="15">Every 15 minutes</SelectItem>
                        </SelectContent>
                      </Select>
                    }
                  />

                  <SettingCard
                    title="Pull requests"
                    description="Show the pull requests section in the sidebar, loaded through your connected account. Issue visibility lives under Settings → Issues."
                    action={
                      <Switch
                        checked={settings.showPullRequests}
                        onCheckedChange={settings.setShowPullRequests}
                      />
                    }
                  />

                  <SettingCard
                    settingId="warnings"
                    className={cn(flashHitId === 'warnings' && 'ring-2 ring-primary/60')}
                    title="Warnings"
                    description="Confirmation dialogs before destructive git actions. Turning one off runs that action without asking — the same as dismissing its dialog with “Do not show again”."
                  >
                    <div className="flex flex-col divide-y divide-border-subtle">
                      <SettingRow
                        title="Delete file"
                        control={
                          <Switch
                            checked={settings.confirmDeleteFile}
                            onCheckedChange={settings.setConfirmDeleteFile}
                            aria-label="Confirm before deleting a file"
                          />
                        }
                      />
                      <SettingRow
                        title="Delete branch"
                        control={
                          <Switch
                            checked={settings.confirmDeleteBranch}
                            onCheckedChange={settings.setConfirmDeleteBranch}
                            aria-label="Confirm before deleting a branch"
                          />
                        }
                      />
                      <SettingRow
                        title="Hard reset"
                        control={
                          <Switch
                            checked={settings.confirmHardReset}
                            onCheckedChange={settings.setConfirmHardReset}
                            aria-label="Confirm before a hard reset"
                          />
                        }
                      />
                      <SettingRow
                        title="Force push"
                        control={
                          <Switch
                            checked={settings.confirmForcePush}
                            onCheckedChange={settings.setConfirmForcePush}
                            aria-label="Confirm before a force push"
                          />
                        }
                      />
                      <SettingRow
                        title="Remove worktree"
                        control={
                          <Switch
                            checked={settings.confirmRemoveWorktree}
                            onCheckedChange={settings.setConfirmRemoveWorktree}
                            aria-label="Confirm before removing a worktree"
                          />
                        }
                      />
                      <SettingRow
                        title="Drop stash"
                        control={
                          <Switch
                            checked={settings.confirmDropStash}
                            onCheckedChange={settings.setConfirmDropStash}
                            aria-label="Confirm before dropping a stash"
                          />
                        }
                      />
                      <SettingRow
                        title="Discard all unstaged"
                        control={
                          <Switch
                            checked={settings.confirmDiscardUnstaged}
                            onCheckedChange={settings.setConfirmDiscardUnstaged}
                            aria-label="Confirm before discarding all unstaged changes"
                          />
                        }
                      />
                    </div>
                  </SettingCard>

                  <CliToolCard />

                  <EditorCard />

                  <SettingCard
                    title="Profiles"
                    description="Work and personal identities, each with the hosting accounts linked to it. A repository is assigned to one profile the first time you commit or push, and that choice stays with the repository."
                    action={
                      !addingProfile && settings.profiles.length > 0 ? (
                        <Button variant="secondary" size="sm" onClick={() => setAddingProfile(true)}>
                          <Plus className="size-3.5" /> New profile
                        </Button>
                      ) : undefined
                    }
                  >
                    <div className="flex flex-col gap-2">
                      {settings.profiles.map((profile) => {
                        const isActive = activeProfile?.id === profile.id;
                        return (
                          <div
                            key={profile.id}
                            className={cn(
                              'rounded-lg border p-3 transition-colors',
                              isActive ? 'border-primary/40 bg-primary/5' : 'border-border-subtle bg-surface-raised/40',
                            )}
                          >
                            <div className="flex items-center gap-3">
                              <Avatar name={profile.name} email={profile.email} size={32} />
                              <div className="min-w-0 flex-1 leading-tight">
                                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                                  <span className="truncate">{profile.label}</span>
                                  {isActive && (
                                    <Badge tone="primary">
                                      <Check className="size-3" /> {repo ? 'In use here' : 'In use'}
                                    </Badge>
                                  )}
                                </p>
                                <p className="truncate text-xs text-faint">
                                  {profile.name} · {profile.email}
                                </p>
                              </div>
                              {!isActive && (
                                <Button variant="secondary" size="sm" onClick={() => void applyProfile(profile)}>
                                  {repo ? 'Use for this repo' : 'Use'}
                                </Button>
                              )}
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="icon-sm" aria-label={`${profile.label} profile actions`}>
                                    <MoreHorizontal className="size-3.5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                  <DropdownMenuItem disabled={isActive} onClick={() => void applyProfile(profile)}>
                                    <Check />{' '}
                                    {repo ? (
                                      <ShortcutLabel text="Use for this repo" shortcutKey="u" />
                                    ) : (
                                      <ShortcutLabel text="Use as global identity" shortcutKey="u" />
                                    )}
                                  </DropdownMenuItem>
                                  <DropdownMenuItem destructive onClick={() => void removeProfile(profile)}>
                                    <Trash2 /> <ShortcutLabel text="Remove profile…" shortcutKey="r" />
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                            {sortedAccounts.length > 0 && (
                              <div className="mt-3 flex flex-col gap-1.5 border-t border-border-subtle pt-2.5">
                                <div className="flex items-baseline justify-between gap-2">
                                  <span className="text-[11px] font-medium text-faint">
                                    Linked accounts
                                    <span className="font-normal">
                                      {' '}· {sortedAccounts.filter((a) => profile.accounts?.[a.host] === a.username).length} of{' '}
                                      {sortedAccounts.length}
                                    </span>
                                  </span>
                                  <span className="text-[11px] text-faint">Tried first for their host</span>
                                </div>
                                <div className="flex flex-col divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
                                  {sortedAccounts.map((account) => {
                                    const linked = profile.accounts?.[account.host] === account.username;
                                    return (
                                      <label
                                        key={`${account.host}:${account.username}`}
                                        className="flex cursor-pointer items-center gap-2.5 px-2.5 py-1.5"
                                      >
                                        <span
                                          className={cn(
                                            'flex size-6 shrink-0 items-center justify-center rounded [&_svg]:size-3.5',
                                            linked ? 'bg-primary/15 text-primary' : 'bg-surface-raised text-muted',
                                          )}
                                        >
                                          {providerIcon(account.provider)}
                                        </span>
                                        <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-xs">
                                          <span className={cn('truncate font-medium', linked ? 'text-foreground' : 'text-muted')}>
                                            {account.username}
                                          </span>
                                          <span className="min-w-0 truncate text-faint">@ {account.host}</span>
                                        </span>
                                        <Switch
                                          checked={linked}
                                          aria-label={`Link ${account.username} on ${account.host} to ${profile.label}`}
                                          onCheckedChange={(on) => setAccountLinked(profile, account, on === true)}
                                        />
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}

                      {settings.profiles.length === 0 && !addingProfile && (
                        <SettingEmpty
                          icon={<UsersRound className="size-4" />}
                          title="No profiles yet"
                          description="Add Work and Personal once, then every repository picks the right name, email and account."
                          action={
                            <Button variant="secondary" size="sm" onClick={() => setAddingProfile(true)}>
                              <Plus className="size-3.5" /> New profile
                            </Button>
                          }
                        />
                      )}

                      {addingProfile && (
                        <div className="rounded-lg border border-primary/30 bg-primary/5 p-3">
                          <p className="mb-3 text-xs font-medium text-foreground">New profile</p>
                          <div className="grid grid-cols-3 gap-3">
                            <Field label="Label">
                              <Input
                                autoFocus
                                placeholder="Work"
                                value={profileLabel}
                                onChange={(e) => setProfileLabel(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') addProfile();
                                  if (e.key === 'Escape') setAddingProfile(false);
                                }}
                              />
                            </Field>
                            <Field label="Name">
                              <Input
                                placeholder="Your Name"
                                value={profileName}
                                onChange={(e) => setProfileName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') addProfile();
                                  if (e.key === 'Escape') setAddingProfile(false);
                                }}
                              />
                            </Field>
                            <Field label="Email">
                              <Input
                                placeholder="you@company.com"
                                value={profileEmail}
                                onChange={(e) => setProfileEmail(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') addProfile();
                                  if (e.key === 'Escape') setAddingProfile(false);
                                }}
                              />
                            </Field>
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-3">
                            <span className="text-[11px] text-faint">
                              Link hosting accounts to the profile after adding it.
                            </span>
                            <span className="flex gap-2">
                              <Button variant="ghost" size="sm" onClick={() => setAddingProfile(false)}>
                                Cancel
                              </Button>
                              <Button
                                size="sm"
                                disabled={!profileLabel.trim() || !profileName.trim() || !profileEmail.trim()}
                                onClick={addProfile}
                              >
                                Add profile
                              </Button>
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </SettingCard>
                </div>
              )}

              {section === 'git' && settingsScope === 'repository' && pickedRepo && (
                <div className="flex flex-col gap-4" data-settings-section="git">
                  <SettingCard
                    settingId="git-identity"
                    title="Identity for this repository"
                    description="The name and email written on commits made here. Saved to this repository, so it wins over your global git config."
                    className={cn(flashHitId === 'git-identity' && 'ring-2 ring-primary/60')}
                    action={
                      activeProfile ? (
                        <Badge tone="primary" className="mt-0.5">
                          <UserRound className="size-3" /> {activeProfile.label}
                        </Badge>
                      ) : undefined
                    }
                  >
                    <div className="grid grid-cols-2 gap-3">
                      <Field label="Name">
                        <Input value={gitName} onChange={(e) => setGitName(e.target.value)} placeholder="Your Name" />
                      </Field>
                      <Field label="Email">
                        <Input
                          value={gitEmail}
                          onChange={(e) => setGitEmail(e.target.value)}
                          placeholder="you@example.com"
                        />
                      </Field>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-3">
                      <span className="text-[11px] text-faint">
                        {`Writes user.name and user.email to ${pickedRepo.name}/.git/config`}
                      </span>
                      <Button size="sm" onClick={() => void saveIdentity()}>
                        Save identity
                      </Button>
                    </div>
                  </SettingCard>
                </div>
              )}

              {section === 'incantations' && settingsScope === 'global' && (
                <div className="flex flex-col gap-4" data-settings-section="incantations">
                  <CommitPrefixCard />
                  <CommitStyleCard />
                  <QuickCommitsCard />
                </div>
              )}

              {section === 'incantations' && settingsScope === 'repository' && pickedRepo && (
                <div className="flex flex-col gap-4" data-settings-section="incantations">
                  <CommitPrefixCard settingId="commit-prefix-repo" />
                  <CommitStyleCard settingId="commit-style-repo" rulesOnly />
                  <QuickCommitsCard settingId="quick-commits-repo" repositoryOnly />
                </div>
              )}

              {section === 'worktrees' && settingsScope === 'global' && (
                <div className="flex flex-col gap-4">
                  <WorktreeLocationCard />
                  <WorktreeSetupScriptCard />
                </div>
              )}

              {section === 'worktrees' && settingsScope === 'repository' && pickedRepo && (
                <div className="flex flex-col gap-4">
                  <WorktreeSetupScriptOverrideCard />
                  <WorktreeManageCard />
                </div>
              )}

              {section === 'hooks' && settingsScope === 'repository' && pickedRepo && (
                <HooksSettings repoPath={pickedRepo.path} />
              )}

              {section === 'actions' && <ActionsSettings />}

              {section === 'accounts' && (
                <div className="flex flex-col gap-4">
                  <AccountsTab />
                  <CredentialHelperCard />
                  <SshCard />
                </div>
              )}

              {section === 'ai' && (
                <div className="flex flex-col gap-4">
                  <SettingCard
                    title="Provider"
                    description={
                      settings.ai.provider === 'cli'
                        ? 'Uses an AI CLI already installed on this machine — Claude Code, Codex, Gemini CLI, OpenCode or Antigravity — with its own login and quota. No API key needed.'
                        : 'Used for commit messages, diff explanations, conflict help and reviews. Local models via Ollama or LM Studio need no API key.'
                    }
                    action={
                      <Select
                        value={settings.ai.provider}
                        onValueChange={(value) => settings.setAiProvider(value as AiProviderKind)}
                      >
                        <SelectTrigger className="h-8 w-48">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(AI_PROVIDER_PRESETS) as AiProviderKind[]).map((kind) => (
                            <SelectItem key={kind} value={kind}>
                              {AI_PROVIDER_PRESETS[kind].label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    }
                  >
                    <div className="flex flex-col gap-3">
                      {settings.ai.provider === 'cli' ? (
                        <>
                          <CliAgentPicker />
                          <Field label="Model override" hint="optional, the CLI's default when empty">
                            <Input
                              value={settings.ai.model}
                              onChange={(e) => settings.setAi({ model: e.target.value })}
                              placeholder="CLI default"
                            />
                          </Field>
                        </>
                      ) : (
                        <>
                          {preset.needsApiKey && (
                            <Field label="API key">
                              <Input
                                type="password"
                                value={settings.ai.apiKey}
                                onChange={(e) => settings.setAi({ apiKey: e.target.value })}
                                placeholder="sk-…"
                              />
                            </Field>
                          )}
                          <Field label="Base URL" hint={`optional, defaults to ${preset.defaultBaseUrl}`}>
                            <Input
                              value={settings.ai.baseUrl ?? ''}
                              onChange={(e) => settings.setAi({ baseUrl: e.target.value })}
                              placeholder={preset.defaultBaseUrl}
                            />
                          </Field>
                          <ModelField />
                        </>
                      )}
                      <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-3">
                        <span className="flex items-center gap-1.5 text-xs">
                          {aiStatus === 'ok' && (
                            <>
                              <span className="size-1.5 rounded-full bg-success" />
                              <span className="text-success">Reachable</span>
                            </>
                          )}
                          {aiStatus === 'fail' && (
                            <>
                              <span className="size-1.5 rounded-full bg-danger" />
                              <span className="text-danger">Not reachable. Check the key, URL or that the local server is running.</span>
                            </>
                          )}
                          {aiStatus === 'untested' && <span className="text-faint">Connection not tested yet</span>}
                          {aiStatus === 'stale' && <span className="text-faint">Settings changed since the last test</span>}
                        </span>
                        <Button variant="secondary" size="sm" onClick={() => void testAi()} disabled={testing}>
                          {testing ? <Spinner /> : <Wifi className="size-3.5" />}
                          Test connection
                        </Button>
                      </div>
                    </div>
                  </SettingCard>
                  <AgentCommandsCard />
                  <BuiltinAgentsCard />
                  <OrchestrationRolesCard />
                  <ReviewStyleCard />
                  <ReviewPresetsCard />
                  <AtomicCommitsCard />
                </div>
              )}

              {section === 'updates' && <UpdatesSettings />}

              {section === 'issues' && settingsScope === 'global' && <GitHubIssuesVisibilityCard />}

              {section === 'issues' && settingsScope === 'global' && (
                <div className="space-y-4">
                  <TaskProvidersCard />
                  <TaskBranchTemplateCard />
                </div>
              )}

              {section === 'issues' && settingsScope === 'repository' && pickedRepo && (
                <TaskSettings mainPath={pickedRepo.path} />
              )}

              {section === 'shortcuts' && (
                <div className="space-y-4">
                  <SettingCard
                    title="Keyboard shortcuts"
                    description={`Press ? anywhere for the keys that work on this screen, or ${modKey()}+K for every shortcut.`}
                  >
                    <KeymapList bindings={KEYMAP} />
                  </SettingCard>
                  <RepoJumpShortcutsCard />
                </div>
              )}
            </div>
            </SettingsDialogRepoProvider>
          </div>
        </div>
      </DialogContent>
    </Dialog>
    <LogoPickerDialog
      repo={logoPickerOpen && pickedRepo ? pickedRepo : null}
      onClose={() => setLogoPickerOpen(false)}
    />
    </>
  );
}
