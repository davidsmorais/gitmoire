import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FolderOpen, FolderTree } from 'lucide-react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Tabs,
  TabsList,
  TabsTrigger,
  cn,
} from '@darkmagicstudios/design-system';
import { parentDirectory, suggestWorktreeLocation, suggestWorktreePath } from '@darkmagicstudios/core';
import {
  forgeIssuePrompt,
  linearIssuePrompt,
  linearPriorityLabel,
  suggestForgeBranchName,
  suggestLinearBranchName,
} from '@darkmagicstudios/core';
import { ipc, pickDirectory } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { useSettings } from '@/features/settings/store';
import { useAgents } from '@/features/agents/store';
import { launchWithPrompt } from '@/features/agents/agentLaunch';
import { resolveAgentStyle } from '@/features/agents/agentStyle';
import { useLinear } from '@/features/linear/store';
import { clearLinearBranchMapping, notifyLinearWorkStarted } from '@/features/linear/writebackActions';
import { useForge } from '@/features/forge/store';
import { useUi, type CreateWorktreePreset } from '@/features/ui/store';
import { basename } from '@/shared/utils';

type Mode = 'existing' | 'new';

export function CreateWorktreeDialog() {
  const repo = useRepo((s) => s.repo);
  const branches = useRepo((s) => s.branches);
  const worktrees = useRepo((s) => s.worktrees);
  const refresh = useRepo((s) => s.refresh);
  const graphCommits = useGraph((s) => s.commits);
  const dialog = useUi((s) => s.dialog);
  const rawContext = useUi((s) => s.dialogContext);
  const closeDialog = useUi((s) => s.closeDialog);
  const worktreeRoot = useSettings((s) => s.worktreeRoot);
  const setWorktreeRoot = useSettings((s) => s.setWorktreeRoot);
  const open = dialog === 'createWorktree';
  const preset: CreateWorktreePreset | null =
    open &&
    rawContext &&
    typeof rawContext === 'object' &&
    !('oids' in rawContext) &&
    !('baseOid' in rawContext) &&
    !('paths' in rawContext) &&
    !('index' in rawContext) &&
    !('message' in rawContext) &&
    !('section' in rawContext) &&
    !('direction' in rawContext) &&
    !('url' in rawContext) &&
    !('issue' in rawContext) &&
    !('replaceTabId' in rawContext)
      ? rawContext
      : null;

  const path = repo?.path ?? '';
  const mainPath = repo?.mainPath ?? repo?.path ?? '';
  const repoName = basename(mainPath) || 'worktree';
  const setupPreview = useSettings((s) =>
    s.effectiveWorktreeSetupScript(repo?.mainPath ?? repo?.path ?? null).trim(),
  );

  const [mode, setMode] = useState<Mode>('new');
  const [existingBranch, setExistingBranch] = useState('');
  const [newBranch, setNewBranch] = useState('');
  const [directory, setDirectory] = useState('');
  const [openAfter, setOpenAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [envFiles, setEnvFiles] = useState<string[]>([]);
  const [envLoading, setEnvLoading] = useState(false);
  const [copyEnv, setCopyEnv] = useState(true);
  const [linearIssueId, setLinearIssueId] = useState<string | null>(null);
  const [forgeIssueNumber, setForgeIssueNumber] = useState<number | null>(null);
  const directoryTouched = useRef(false);
  const linearSuggestion = useRef<string | null>(null);
  const forgeSuggestion = useRef<string | null>(null);

  const linearProjectByRepo = useSettings((s) => s.linearProjectByRepo);
  const linearMappedProject = mainPath ? (linearProjectByRepo[mainPath] ?? null) : null;
  const linearIssuesByProject = useLinear((s) => s.issuesByProject);
  const linearLoadingByProject = useLinear((s) => s.issuesLoadingByProject);
  const linearErrorByProject = useLinear((s) => s.issuesErrorByProject);
  const linearHasKey = useLinear((s) => s.hasKey);
  const linearIssues = useMemo(
    () => (linearMappedProject ? (linearIssuesByProject[linearMappedProject.id] ?? []) : []),
    [linearIssuesByProject, linearMappedProject],
  );
  const linearLoading = linearMappedProject ? (linearLoadingByProject[linearMappedProject.id] ?? false) : false;
  const linearError = linearMappedProject ? (linearErrorByProject[linearMappedProject.id] ?? null) : null;
  const linearIssue = linearIssues.find((entry) => entry.id === linearIssueId) ?? null;
  const forgeIssues = useForge((s) => s.issues);
  const forgeIssue = forgeIssueNumber !== null ? (forgeIssues.find((entry) => entry.number === forgeIssueNumber) ?? null) : null;

  const heldBranches = useMemo(() => {
    const held = new Map<string, string>();
    for (const wt of worktrees) if (wt.branch) held.set(wt.branch, wt.name);
    return held;
  }, [worktrees]);

  const availableBranches = useMemo(() => {
    const locals = branches.filter((b) => !b.isRemote && !heldBranches.has(b.name) && !b.isHead);
    const localNames = new Set(branches.filter((b) => !b.isRemote).map((b) => b.name));
    const remotes = branches.filter((b) => {
      if (!b.isRemote) return false;
      const local = b.name.split('/').slice(1).join('/');
      return !localNames.has(local) && !heldBranches.has(local);
    });
    return [...locals, ...remotes];
  }, [branches, heldBranches]);

  const baseOid = preset?.oid ?? null;
  const baseSummary = useMemo(
    () => (baseOid ? graphCommits.find((c) => c.oid === baseOid)?.summary ?? null : null),
    [baseOid, graphCommits],
  );

  useEffect(() => {
    if (!open) return;
    directoryTouched.current = false;
    linearSuggestion.current = null;
    forgeSuggestion.current = null;
    setBusy(false);
    setOpenAfter(true);
    const presetBranch = preset?.branch ?? '';
    setNewBranch(presetBranch);
    setLinearIssueId(preset?.linearIssueId ?? null);
    setForgeIssueNumber(preset?.forgeIssueNumber ?? null);
    if (preset?.linearIssueId || preset?.forgeIssueNumber) {
      setMode('new');
      setExistingBranch('');
    } else if (preset?.branch) {
      setMode('existing');
      setExistingBranch(preset.branch);
    } else {
      setMode('new');
      setExistingBranch('');
    }
    if (linearMappedProject) void useLinear.getState().loadIssues(linearMappedProject.id);
  }, [open, preset?.branch, preset?.oid, preset?.linearIssueId, preset?.forgeIssueNumber, linearMappedProject?.id]);

  useEffect(() => {
    if (!open || !mainPath) {
      setEnvFiles([]);
      return;
    }
    setEnvLoading(true);
    ipc
      .worktreeEnvFiles(mainPath)
      .then(
        (files) => {
          setEnvFiles(files);
          setCopyEnv(files.length > 0);
        },
        () => setEnvFiles([]),
      )
      .finally(() => setEnvLoading(false));
  }, [open, mainPath]);

  useEffect(() => {
    if (!open || mode !== 'new' || !linearIssue) return;
    const suggestion = suggestLinearBranchName(linearIssue);
    const previous = linearSuggestion.current;
    linearSuggestion.current = suggestion;
    setNewBranch((current) => {
      if (!current.trim()) return suggestion;
      if (previous && current === previous) return suggestion;
      return current;
    });
  }, [open, mode, linearIssue]);

  useEffect(() => {
    if (!open || mode !== 'new' || !forgeIssue || linearIssue) return;
    const suggestion = suggestForgeBranchName(forgeIssue);
    const previous = forgeSuggestion.current;
    forgeSuggestion.current = suggestion;
    setNewBranch((current) => {
      if (!current.trim()) return suggestion;
      if (previous && current === previous) return suggestion;
      return current;
    });
  }, [open, mode, forgeIssue, linearIssue]);

  const branch = mode === 'existing' ? existingBranch : newBranch.trim();
  const effectiveBranch =
    mode === 'existing' ? existingBranch.split('/').slice(existingBranch.includes('/') && branches.find((b) => b.name === existingBranch)?.isRemote ? 1 : 0).join('/') : branch;

  useEffect(() => {
    if (!open || directoryTouched.current) return;
    setDirectory(suggestWorktreeLocation(worktreeRoot, mainPath, effectiveBranch || 'new'));
  }, [open, worktreeRoot, mainPath, effectiveBranch]);

  const canSubmit = !busy && branch.length > 0 && directory.trim().length > 0;

  const submit = async () => {
    if (!canSubmit || !repo) return;
    setBusy(true);
    const issuePrompt = linearIssue
      ? linearIssuePrompt(linearIssue)
      : forgeIssue
        ? forgeIssuePrompt(forgeIssue)
        : null;
    try {
      const created = await ipc.worktreeAdd(path, {
        directory: directory.trim(),
        branch,
        createBranch: mode === 'new',
        base: mode === 'new' ? baseOid : null,
      });
      if (!worktreeRoot && parentDirectory(created) !== parentDirectory(mainPath)) {
        setWorktreeRoot(parentDirectory(created));
      }
      let copiedEnv: string[] = [];
      if (copyEnv && envFiles.length > 0 && mainPath) {
        try {
          copiedEnv = await ipc.worktreeCopyEnv(mainPath, created);
        } catch (error) {
          toast.warning('Worktree created, environment files were not copied', {
            description: `The folder and branch are ready — copy them manually. ${(error as { message?: string }).message ?? error}`,
          });
        }
      }
      const envSummary =
        copiedEnv.length > 0
          ? `Copied ${copiedEnv.length === 1 ? 'environment file' : 'environment files'}: ${copiedEnv.slice(0, 4).join(', ')}${copiedEnv.length > 4 ? '…' : ''}`
          : null;
      const setupScript = useSettings.getState().effectiveWorktreeSetupScript(mainPath).trim();
      if (setupScript) {
        toast.info(`Running setup in ${basename(created)}…`, {
          description: setupScript.length > 80 ? `${setupScript.slice(0, 80)}…` : setupScript,
        });
        try {
          const output = await ipc.worktreeRunSetup(created, setupScript);
          toast.success(`Worktree ready · ${basename(created)}`, {
            description: [envSummary, output.trim() ? output.trim().slice(0, 300) : 'Setup script finished.']
              .filter(Boolean)
              .join('\n'),
          });
        } catch (error) {
          toast.error(`Worktree created, setup failed: ${(error as { message?: string }).message ?? error}`, {
            description: 'The folder and branch are ready — fix the script in Settings → Worktrees and run it manually.',
          });
        }
      } else {
        toast.success(`Worktree ready · ${basename(created)}`, {
          description:
            envSummary ??
            'Ignored files such as node_modules are not copied. Set a setup script in Settings → Worktrees to install them automatically.',
        });
      }
      if (linearIssue) {
        notifyLinearWorkStarted(linearIssue, mainPath, effectiveBranch);
      } else if (mode === 'new' && effectiveBranch) {
        clearLinearBranchMapping(mainPath, effectiveBranch);
      }
      closeDialog();
      if (openAfter) {
        await useRepo.getState().open(created);
        if (issuePrompt) {
          const agents = await useAgents.getState().ensureDetected();
          const agent = agents[0];
          if (!agent) {
            toast.info('No AI CLI detected — open an agent from the sidebar to use the issue prompt.');
          } else {
            const style = resolveAgentStyle(agent.id, useSettings.getState().builtinAgents[agent.id]);
            const launch = launchWithPrompt(agent.id, null, agent.version, issuePrompt);
            useAgents.getState().focusOrOpenAgent(created, {
              name: agent.label,
              program: agent.path,
              args: launch.args,
              commandId: `detected:${agent.id}`,
              color: style.color,
              icon: style.icon,
              avatar: style.avatar,
              ...(launch.initialPrompt ? { initialPrompt: launch.initialPrompt } : {}),
            });
          }
        }
      } else {
        await refresh();
      }
    } catch (error) {
      toast.error(`Could not create worktree: ${(error as { message?: string }).message ?? error}`);
    } finally {
      setBusy(false);
    }
  };

  const browse = async () => {
    const dir = await pickDirectory('Choose where to create the worktree');
    if (!dir) return;
    directoryTouched.current = true;
    setDirectory(suggestWorktreePath(dir, repoName, effectiveBranch || 'new'));
  };
  const openSettingsDialog = useUi((s) => s.openDialog);

  const baseLabel = baseOid
    ? `${baseOid.slice(0, 8)}${baseSummary ? ` · ${baseSummary}` : ''}`
    : repo?.headBranch ?? 'the current HEAD';

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderTree className="size-4 text-primary" />
            New worktree
          </DialogTitle>
          <DialogDescription>
            A second folder for this repository with its own checked-out branch. Work on two
            things at once without stashing, and keep every commit in the same history.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="new">New branch</TabsTrigger>
              <TabsTrigger value="existing">Existing branch</TabsTrigger>
            </TabsList>
          </Tabs>

          {mode === 'new' ? (
            <label className="flex flex-col gap-1.5 text-xs text-muted">
              Branch name
              <Input
                autoFocus
                placeholder="feature/parallel-task"
                value={newBranch}
                onChange={(e) => setNewBranch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit();
                }}
                className="font-mono"
              />
              <span className="text-[11px] text-faint [overflow-wrap:anywhere]">
                Starts from {baseLabel}.
              </span>
            </label>
          ) : (
            <label className="flex flex-col gap-1.5 text-xs text-muted">
              Branch
              <Select value={existingBranch} onValueChange={setExistingBranch}>
                <SelectTrigger className="h-9 font-mono">
                  <SelectValue placeholder="Choose a branch" />
                </SelectTrigger>
                <SelectContent>
                  {availableBranches.length === 0 && (
                    <div className="px-2 py-1.5 text-xs text-faint">
                      Every branch is already checked out somewhere.
                    </div>
                  )}
                  {availableBranches.map((b) => (
                    <SelectItem key={b.name} value={b.name}>
                      <span className="font-mono">{b.name}</span>
                      {b.isRemote && <span className="ml-2 text-[10px] text-faint">remote</span>}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <span className="text-[11px] text-faint">
                Branches already open in a worktree are not listed; git allows one folder per branch.
              </span>
            </label>
          )}

          <label className="flex flex-col gap-1.5 text-xs text-muted">
            Folder
            <div className="flex gap-2">
              <Input
                value={directory}
                onChange={(e) => {
                  directoryTouched.current = true;
                  setDirectory(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit();
                }}
                placeholder="/path/to/new-folder"
                className="font-mono"
              />
              <Button variant="secondary" size="icon" aria-label="Browse for a parent folder" onClick={() => void browse()}>
                <FolderOpen />
              </Button>
            </div>
            <span className="text-[11px] text-faint">
              Created in the worktrees folder from Settings, otherwise beside the repository. The
              folder must not exist yet.
            </span>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
            <Checkbox checked={openAfter} onCheckedChange={(v) => setOpenAfter(v === true)} />
            Open it in a new tab
          </label>
          {!envLoading && envFiles.length > 0 && (
            <label className="flex cursor-pointer items-start gap-2 text-xs text-muted">
              <Checkbox checked={copyEnv} onCheckedChange={(v) => setCopyEnv(v === true)} />
              <span>
                Copy environment files
                <span className="block text-[11px] text-faint [overflow-wrap:anywhere]">
                  {envFiles.length === 1 ? '1 ignored file' : `${envFiles.length} ignored files`} (
                  {envFiles.length <= 3
                    ? envFiles.join(', ')
                    : `${envFiles.slice(0, 3).join(', ')} +${envFiles.length - 3} more`}
                  ) copied from the main folder into the new worktree. Never committed.
                </span>
              </span>
            </label>
          )}
          {forgeIssues.length > 0 && mode === 'new' && (
            <div className="flex flex-col gap-1.5 text-xs text-muted">
              <span>
                Repository issue
                <span className="ml-1.5 text-[11px] text-faint">
                  assigned issues first
                </span>
              </span>
              <div className="flex gap-2">
                <Select
                  value={forgeIssueNumber !== null ? String(forgeIssueNumber) : '__none'}
                  onValueChange={(value) => {
                    setForgeIssueNumber(value === '__none' ? null : Number(value));
                    if (value !== '__none') setLinearIssueId(null);
                  }}
                >
                  <SelectTrigger className="h-9 flex-1">
                    <SelectValue placeholder="No issue — just a branch" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none">No issue — just a branch</SelectItem>
                    {forgeIssues.map((entry) => (
                      <SelectItem key={entry.number} value={String(entry.number)}>
                        <span className="font-mono">#{entry.number}</span>
                        <span className="ml-2">{entry.title}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}
          {linearMappedProject ? (
            <div className="flex flex-col gap-1.5 text-xs text-muted">
              <span>
                Linear issue · {linearMappedProject.name}
                <span className="ml-1.5 text-[11px] text-faint">
                  assigned to you, highest priority first
                </span>
              </span>
              {linearHasKey === false ? (
                <button
                  className="rounded-md border border-dashed border-border-subtle px-2.5 py-2 text-left text-[11px] text-muted hover:bg-surface-raised"
                  onClick={() => openSettingsDialog('settings', { section: 'issues' })}
                >
                  Connect Linear in Settings → Issues to pick an issue.
                </button>
              ) : linearError ? (
                <button
                  className="rounded-md border border-dashed border-border-subtle px-2.5 py-2 text-left text-[11px] text-muted hover:bg-surface-raised"
                  onClick={() => void useLinear.getState().loadIssues(linearMappedProject.id)}
                >
                  Could not load Linear issues. Click to retry.
                </button>
              ) : (
                <div className="flex gap-2">
                  <Select
                    value={linearIssueId ?? '__none'}
                    onValueChange={(value) => {
                      setLinearIssueId(value === '__none' ? null : value);
                      if (value !== '__none') setForgeIssueNumber(null);
                    }}
                  >
                    <SelectTrigger className="h-9 flex-1">
                      <SelectValue placeholder={linearLoading ? 'Loading issues…' : 'No issue — just a branch'} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none">No issue — just a branch</SelectItem>
                      {linearIssues.map((entry) => (
                        <SelectItem key={entry.id} value={entry.id}>
                          <span className="font-mono">{entry.identifier}</span>
                          <span className="ml-2">{entry.title}</span>
                          <span className="ml-2 text-[10px] text-faint">{linearPriorityLabel(entry.priority)}</span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              {linearIssue && (
                <span className="text-[11px] text-faint [overflow-wrap:anywhere]">
                  The issue is pasted into the agent terminal as an editable starting prompt — nothing
                  is submitted automatically.
                </span>
              )}
              {forgeIssue && !linearIssue && (
                <span className="text-[11px] text-faint [overflow-wrap:anywhere]">
                  The issue is pasted into the agent terminal as an editable starting prompt — nothing
                  is submitted automatically.
                </span>
              )}
            </div>
          ) : (
            <button
              className="rounded-md border border-dashed border-border-subtle px-2.5 py-2 text-left text-[11px] text-faint hover:bg-surface-raised hover:text-muted"
              onClick={() => openSettingsDialog('settings', { section: 'issues' })}
            >
              Map a Linear project to this repository in Settings → Issues to start worktrees from
              your assigned issues.
            </button>
          )}
          {setupPreview && (
            <p className="rounded-md border border-border-subtle bg-surface-raised/40 px-2.5 py-1.5 text-[11px] leading-relaxed text-muted">
              Setup script from Settings → Worktrees runs here after creation.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
          <Button disabled={!canSubmit} onClick={() => void submit()} className={cn(busy && 'gap-2')}>
            {busy ? <Spinner className="text-primary-foreground" /> : null}
            Create worktree
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
