import { useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, RefreshCw, Settings2, SquareTerminal } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Hint,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { CLI_AGENTS } from '@darkmagicstudios/core';
import { useProjects } from '@/features/home/projectsStore';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { useUi } from '@/features/ui/store';
import { useAgents, type AgentLaunch } from './store';
import { agentsShellLaunch, openAgentsShell } from './openAgentsShell';
import { DEFAULT_AGENT_STYLE, resolveAgentStyle } from './agentStyle';
import { AgentIcon } from './AgentIcon';
import { summonShortcutLabel } from '@/shared/summonShortcut';
import { basename } from '@/shared/utils';
import { toast } from 'sonner';
import { createAgentWorktree } from '@/features/worktrees/createAgentWorktree';
import { WorktreeOption } from '@/features/worktrees/WorktreeOption';
import { useWorktreeOption } from '@/features/worktrees/useWorktreeOption';
import { StartBranchSelect } from '@/features/worktrees/StartBranchSelect';
import { useRepoBranches } from '@/features/worktrees/useRepoBranches';
import { branchNameError, shortId, suggestAgentBranch } from '@/features/worktrees/agentBranchName';
import { useUndo } from '@/features/history/undoStore';
import { ipc } from '@/core/ipc';

export function AddAgentDialog() {
  const open = useUi((s) => s.dialog === 'addAgent');
  const closeDialog = useUi((s) => s.closeDialog);
  const openDialog = useUi((s) => s.openDialog);
  const dialogContext = useUi((s) => s.dialogContext);
  const replaceTabId =
    dialogContext && typeof dialogContext === 'object' && 'replaceTabId' in dialogContext
      ? String(dialogContext.replaceTabId)
      : null;
  const repoPathOpen = useRepo((s) => s.repo?.path ?? null);
  const launchPath = useAgents((s) => s.launchPath);
  const repoTabs = useUi((s) => s.repoTabs);
  const discoveries = useProjects((s) => s.discoveries);
  const [selectedRepo, setSelectedRepo] = useState<string | null>(null);
  const repoPath = selectedRepo ?? repoPathOpen ?? launchPath;
  const commands = useSettings((s) => s.agentCommands);
  const builtinAgents = useSettings((s) => s.builtinAgents);
  const agents = useAgents((s) => s.detected);
  const hiddenAgents = useAgents((s) => s.hiddenAgents);
  const hideAgent = useAgents((s) => s.hideAgent);
  const unhideAgent = useAgents((s) => s.unhideAgent);
  const scanning = useAgents((s) => s.detecting);
  const refreshDetected = useAgents((s) => s.refreshDetected);
  const ensureDetected = useAgents((s) => s.ensureDetected);
  const [useWorktree, setUseWorktree] = useWorktreeOption('addAgent');
  const [branchEdit, setBranchEdit] = useState('');
  const [startBranch, setStartBranch] = useState<string | null>(null);
  const [baseBranch, setBaseBranch] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [branchId, setBranchId] = useState(shortId);
  const branchInvalid = useWorktree && branchEdit.trim() !== '' && branchNameError(branchEdit) !== null;
  const { branches, headBranch } = useRepoBranches(repoPath, open);

  useEffect(() => {
    if (open) void ensureDetected();
    if (open) setSelectedRepo(repoPathOpen ?? launchPath);
    if (open) {
      setBranchEdit('');
      setBranchId(shortId());
    }
  }, [open, ensureDetected]);

  useEffect(() => {
    setStartBranch(null);
    setBaseBranch(null);
  }, [repoPath]);

  const repoGroups = useMemo(() => {
    const openPaths = [...repoTabs];
    if (repoPathOpen && !openPaths.includes(repoPathOpen)) openPaths.unshift(repoPathOpen);
    const openSet = new Set(openPaths);
    const other = new Map<string, string>();
    for (const d of discoveries) {
      if (!openSet.has(d.path) && !other.has(d.path)) other.set(d.path, d.name || basename(d.path));
    }
    return {
      open: openPaths.map((path) => ({ path, name: basename(path) })),
      other: Array.from(other, ([path, name]) => ({ path, name })),
    };
  }, [repoTabs, repoPathOpen, discoveries]);

  const launch = async (agent: AgentLaunch) => {
    if (!repoPath || creating || branchInvalid) return;
    let cwd = repoPath;
    if (useWorktree) {
      setCreating(true);
      try {
        const branch = branchEdit.trim() || suggestAgentBranch(agent.name, branchId);
        cwd = await createAgentWorktree(repoPath, branch, baseBranch);
        if (repoPathOpen === repoPath) void useRepo.getState().refresh();
      } catch (error) {
        toast.error(`Could not create worktree: ${(error as { message?: string })?.message ?? String(error)}`);
        return;
      } finally {
        setCreating(false);
      }
    } else if (startBranch && startBranch !== headBranch) {
      setCreating(true);
      try {
        await useUndo.getState().tracked({
          path: repoPath,
          kind: 'checkout',
          label: `Checkout ${startBranch}`,
          action: () => ipc.checkout(repoPath, startBranch),
        });
        if (repoPathOpen === repoPath) void useRepo.getState().refresh();
      } catch (error) {
        toast.error(`Could not check out ${startBranch}: ${(error as { message?: string })?.message ?? String(error)}`);
        return;
      } finally {
        setCreating(false);
      }
    }
    if (replaceTabId) useAgents.getState().replaceTab(replaceTabId, cwd, agent);
    else useAgents.getState().openAgent(cwd, agent);
    closeDialog();
  };

  const hiddenSet = new Set(hiddenAgents);
  const hiddenOptions = hiddenAgents.map((id) => ({
    id,
    label: agents.find((agent) => agent.id === id)?.label ?? CLI_AGENTS[id as keyof typeof CLI_AGENTS]?.label ?? id,
  }));
  const detected = agents
    .filter((agent) => !hiddenSet.has(agent.id))
    .map((agent) => {
      const style = resolveAgentStyle(agent.id, builtinAgents[agent.id]);
      return {
        key: `detected:${agent.id}`,
        name: agent.label,
        program: agent.path,
        args: [] as string[],
        version: agent.version,
        commandId: `detected:${agent.id}`,
        color: style.color,
        icon: style.icon,
        avatar: style.avatar,
        shortcut: builtinAgents[agent.id]?.shortcut ?? '',
      };
    });
  const custom = commands.map((command) => ({
    key: `custom:${command.id}`,
    name: command.name.trim() || command.program,
    program: command.program,
    args: command.args,
    version: '',
    commandId: `custom:${command.id}`,
    color: command.color || DEFAULT_AGENT_STYLE.color,
    icon: command.icon || DEFAULT_AGENT_STYLE.icon,
    avatar: command.avatar,
    shortcut: command.shortcut,
  }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add agent</DialogTitle>
          <DialogDescription>
            Start an interactive agent in a terminal on the Agents screen. Pick one installed on this
            machine, or a custom command you saved in Settings.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted">Repository</span>
          <Select value={repoPath ?? undefined} onValueChange={setSelectedRepo}>
            <SelectTrigger className="h-8 text-xs" aria-label="Repository">
              <SelectValue placeholder="Choose a repository" />
            </SelectTrigger>
            <SelectContent>
              {repoGroups.open.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Open</SelectLabel>
                  {repoGroups.open.map((repo) => (
                    <SelectItem key={repo.path} value={repo.path}>
                      {repo.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {repoGroups.other.length > 0 && (
                <SelectGroup>
                  <SelectLabel>Other</SelectLabel>
                  {repoGroups.other.map((repo) => (
                    <SelectItem key={repo.path} value={repo.path}>
                      {repo.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
            </SelectContent>
          </Select>
        </div>

        <button
          type="button"
          onClick={() => {
            if (!repoPath) return;
            if (replaceTabId) {
              useAgents.getState().replaceTab(replaceTabId, repoPath, agentsShellLaunch());
              closeDialog();
              return;
            }
            openAgentsShell(repoPath);
            closeDialog();
          }}
          disabled={!repoPath || creating}
          className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-raised/40 p-3 text-left transition-colors hover:border-border disabled:opacity-50"
        >
          <span className="flex size-8 items-center justify-center rounded-md bg-surface text-foreground">
            <SquareTerminal className="size-4" />
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block text-sm font-medium text-foreground">Terminal only</span>
            <span className="block text-[11px] text-muted">Plain shell in the selected repository — no AI agent.</span>
          </span>
        </button>

        <WorktreeOption
          checked={useWorktree}
          onCheckedChange={setUseWorktree}
          branch={branchEdit}
          onBranchChange={setBranchEdit}
          placeholder={`agent/<agent>-${branchId} (automatic)`}
          disabled={creating}
          branches={branches}
          base={baseBranch}
          onBaseChange={setBaseBranch}
          currentBranch={headBranch}
        />
        {!useWorktree && (
          <StartBranchSelect
            label="Branch"
            branches={branches}
            value={startBranch}
            onChange={setStartBranch}
            currentLabel={headBranch ? `Current branch · ${headBranch}` : 'Current checkout'}
            hint="The agent starts on this branch. Your working tree switches to it."
            disabled={creating}
          />
        )}
        {creating && (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Spinner /> {useWorktree ? 'Creating worktree…' : 'Switching branch…'}
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted">Detected on this machine</span>
            <div className="flex items-center gap-1">
              {hiddenOptions.length > 0 && (
                <DropdownMenu>
                  <Hint label="Show hidden agents">
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" aria-label="Show hidden agents">
                        <Eye className="size-3.5" /> Hidden ({hiddenOptions.length})
                      </Button>
                    </DropdownMenuTrigger>
                  </Hint>
                  <DropdownMenuContent align="end" className="max-h-64 overflow-y-auto">
                    <DropdownMenuLabel>Hidden agents</DropdownMenuLabel>
                    {hiddenOptions.map(({ id, label }) => (
                      <DropdownMenuItem key={id} onClick={() => unhideAgent(id)}>
                        <span className="min-w-0 truncate">{label}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void refreshDetected()}
                disabled={scanning}
              >
                {scanning ? <Spinner /> : <RefreshCw className="size-3.5" />}
                Scan again
              </Button>
            </div>
          </div>
          {detected.map((option) => (
            <div
              key={option.key}
              className="group flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-raised/40 transition-colors hover:border-border"
            >
              <button
                onClick={() => void launch(option)}
                disabled={!repoPath || creating || branchInvalid}
                className="flex min-w-0 flex-1 items-center gap-3 p-3 text-left disabled:opacity-50"
              >
                <AgentIcon
                  color={option.color}
                  icon={option.icon}
                  avatar={option.avatar}
                  commandId={option.commandId}
                  className="size-8 shrink-0 rounded-md text-base"
                />
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                    <span className="truncate">{option.name}</span>
                    {option.version && (
                      <span className="font-mono text-[11px] font-normal text-faint">
                        {option.version}
                      </span>
                    )}
                    {option.shortcut && (
                      <span className="font-mono text-[10px] text-faint">
                        {summonShortcutLabel(option.shortcut)}
                      </span>
                    )}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-faint">
                    {option.program}
                  </span>
                </span>
              </button>
              <Hint label={`Hide ${option.name}`}>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="mr-1.5 size-7 shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                  aria-label={`Hide ${option.name}`}
                  onClick={() => hideAgent(option.commandId.slice('detected:'.length))}
                >
                  <EyeOff className="size-3.5" />
                </Button>
              </Hint>
            </div>
          ))}
          {scanning && agents.length === 0 && (
            <div className="flex items-center gap-2.5 rounded-md border border-border-subtle p-2.5">
              <div className="size-8 animate-pulse rounded-md bg-surface-raised" />
              <div className="flex flex-1 flex-col gap-1.5">
                <div className="h-3.5 w-32 animate-pulse rounded bg-surface-raised" />
                <div className="h-3 w-56 animate-pulse rounded bg-surface-raised" />
              </div>
            </div>
          )}
          {!scanning && detected.length === 0 && agents.length > 0 && (
            <p className="rounded-md border border-dashed border-border-subtle px-3 py-2 text-[11px] text-faint">
              Every installed agent is hidden. Use the Hidden menu above to show one again.
            </p>
          )}
          {!scanning && agents.length === 0 && (
            <p className="rounded-md border border-dashed border-border-subtle px-3 py-2 text-[11px] text-faint">
              No AI CLI found on this machine. Add a custom command below, then it appears here too.
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
            <Settings2 className="size-3.5" /> Custom agents
          </span>
          {custom.map((option) => (
            <button
              key={option.key}
              onClick={() => void launch(option)}
              disabled={!repoPath || creating || branchInvalid}
              className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-raised/40 p-3 text-left transition-colors hover:border-border disabled:opacity-50"
            >
              <AgentIcon
                color={option.color}
                icon={option.icon}
                avatar={option.avatar}
                commandId={option.commandId}
                className="size-8 rounded-md text-base"
              />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <span className="truncate">{option.name}</span>
                  {option.shortcut && (
                    <span className="font-mono text-[10px] text-faint">
                      {summonShortcutLabel(option.shortcut)}
                    </span>
                  )}
                </span>
                <span className="block truncate font-mono text-[11px] text-faint">
                  {[option.program, ...option.args].join(' ')}
                </span>
              </span>
            </button>
          ))}
          {!scanning && custom.length === 0 && (
            <button
              onClick={() => openDialog('settings', { section: 'ai' })}
              className={cn(
                'flex items-center gap-2 rounded-md border border-dashed border-border-subtle px-3 py-2 text-left text-[11px] text-muted hover:bg-surface-raised',
              )}
            >
              <Badge tone="primary">New</Badge>
              Add a custom agent command in Settings → AI.
            </button>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border-subtle pt-3">
          <Button variant="ghost" size="sm" onClick={() => openDialog('settings', { section: 'ai' })}>
            <Settings2 className="size-3.5" /> Manage custom commands…
          </Button>
          <Button variant="secondary" onClick={closeDialog}>
            Cancel
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
