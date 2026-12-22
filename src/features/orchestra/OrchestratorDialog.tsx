import { useEffect, useMemo, useRef, useState } from 'react';
import { Swords } from 'lucide-react';
import { toast } from 'sonner';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Spinner,
  Textarea,
} from '@darkmagicstudios/design-system';
import {
  forgeIssuePrompt,
  forgeLabel,
  linearIssuePrompt,
  linearPriorityLabel,
  type IssueInfo,
  type LinearIssue,
} from '@darkmagicstudios/core';
import { ipc, type CliToolStatus } from '@/core/ipc';
import { errorMessage } from '@/shared/copy';
import { useRepo } from '@/features/repository/store';
import { useUi, type OrchestratorPreset } from '@/features/ui/store';
import { useAgents } from '@/features/agents/store';
import { useSettings } from '@/features/settings/store';
import { useForge, forgeProviderFor } from '@/features/forge/store';
import { useLinear } from '@/features/linear/store';
import { isLikelyDefaultBranch, notifyLinearWorkStarted } from '@/features/linear/writebackActions';
import { WorktreeOption } from '@/features/worktrees/WorktreeOption';
import { useWorktreeOption } from '@/features/worktrees/useWorktreeOption';
import { useRepoBranches } from '@/features/worktrees/useRepoBranches';
import { branchNameError, shortId, suggestOrchestratorBranch } from '@/features/worktrees/agentBranchName';
import { startOrchestrator } from './engine';
import { composeOrchestratorTask } from './prompts';
import { RolePicker } from './RolePicker';
import type { OrchestraRoles } from './roles';
import type { OrchestraIssueRef } from './types';

export function OrchestratorDialog() {
  const open = useUi((s) => s.dialog === 'orchestrator');
  const rawContext = useUi((s) => s.dialogContext);
  const closeDialog = useUi((s) => s.closeDialog);
  const repo = useRepo((s) => s.repo);
  const repoPathOpen = repo?.path ?? null;
  const launchPath = useAgents((s) => s.launchPath);
  const detected = useAgents((s) => s.detected);
  const ensureDetected = useAgents((s) => s.ensureDetected);
  const repoPath = repoPathOpen ?? launchPath;
  const [task, setTask] = useState('');
  const savedRoles = useSettings((s) => s.orchestraRoles);
  const saveDefaults = useSettings((s) => s.setOrchestraRole);
  const [roles, setRoles] = useState<OrchestraRoles>(savedRoles);
  const [installSkill, setInstallSkill] = useState(true);
  const [skillInstalled, setSkillInstalled] = useState(false);
  const [cli, setCli] = useState<CliToolStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [useWorktree, setUseWorktree] = useWorktreeOption('orchestrator');
  const [branchEdit, setBranchEdit] = useState<string | null>(null);
  const [branchId, setBranchId] = useState(shortId);
  const [baseBranch, setBaseBranch] = useState<string | null>(null);
  const [issueChoice, setIssueChoice] = useState('__none');
  const presetApplied = useRef(false);
  const [forgeBody, setForgeBody] = useState<{ number: number; body: string } | null>(null);
  const [forgeBodyError, setForgeBodyError] = useState<string | null>(null);
  const [forgeBodyLoading, setForgeBodyLoading] = useState(false);

  const preset: OrchestratorPreset | null =
    open && rawContext && typeof rawContext === 'object' && 'issue' in rawContext ? rawContext : null;
  const presetIssue = preset?.issue ?? null;

  const linearProjectByRepo = useSettings((s) => s.linearProjectByRepo);
  const linearHasKey = useLinear((s) => s.hasKey);
  const linearIssuesByProject = useLinear((s) => s.issuesByProject);
  const linearLoadingByProject = useLinear((s) => s.issuesLoadingByProject);
  const linearErrorByProject = useLinear((s) => s.issuesErrorByProject);
  const forgeRepoPath = useForge((s) => s.repoPath);
  const forgeRemote = useForge((s) => s.remote);
  const forgeAccount = useForge((s) => s.hasAccount);
  const forgeIssues = useForge((s) => s.issues);
  const forgeIssuesError = useForge((s) => s.issuesError);

  const linearRepoPath = repo?.mainPath ?? repo?.path ?? '';
  const issuesForRepo =
    repo !== null &&
    repoPath !== null &&
    (repoPath === repo.path || repoPath === repo.mainPath);
  const linearProject = issuesForRepo && linearRepoPath ? (linearProjectByRepo[linearRepoPath] ?? null) : null;
  const linearIssues = useMemo(
    () => (linearProject ? (linearIssuesByProject[linearProject.id] ?? []) : []),
    [linearIssuesByProject, linearProject],
  );
  const linearLoading = linearProject ? (linearLoadingByProject[linearProject.id] ?? false) : false;
  const linearError = linearProject ? (linearErrorByProject[linearProject.id] ?? null) : null;
  const forgeHere =
    issuesForRepo &&
    forgeRepoPath !== null &&
    (forgeRepoPath === repo?.path || forgeRepoPath === repo?.mainPath);
  const availableForgeIssues = forgeHere && forgeAccount ? forgeIssues : [];

  const selectedLinear = useMemo<LinearIssue | null>(() => {
    if (!issueChoice.startsWith('linear:')) return null;
    const id = issueChoice.slice('linear:'.length);
    return linearIssues.find((issue) => issue.id === id) ?? null;
  }, [issueChoice, linearIssues]);
  const selectedForge = useMemo<IssueInfo | null>(() => {
    if (!issueChoice.startsWith('forge:')) return null;
    const number = Number(issueChoice.slice('forge:'.length));
    return availableForgeIssues.find((issue) => issue.number === number) ?? null;
  }, [issueChoice, availableForgeIssues]);

  const issuePrompt = selectedLinear
    ? linearIssuePrompt(selectedLinear)
    : selectedForge
      ? forgeIssuePrompt(
          selectedForge,
          forgeBody?.number === selectedForge.number ? forgeBody.body : undefined,
        )
      : null;
  const issueRef: OrchestraIssueRef | null = selectedLinear
    ? {
        source: 'Linear',
        label: selectedLinear.identifier,
        title: selectedLinear.title,
        url: selectedLinear.url,
      }
    : selectedForge && forgeRemote
      ? {
          source: forgeLabel(forgeRemote.kind),
          label: `#${selectedForge.number}`,
          title: selectedForge.title,
          url: selectedForge.url,
        }
      : null;
  const composedTask = composeOrchestratorTask(issuePrompt, task);
  const issueSeed = selectedLinear
    ? `${selectedLinear.identifier} ${selectedLinear.title}`
    : selectedForge
      ? `issue ${selectedForge.number} ${selectedForge.title}`
      : '';
  const suggestedBranch = useMemo(
    () => suggestOrchestratorBranch(issueSeed || task, branchId),
    [issueSeed, task, branchId],
  );
  const branch = branchEdit ?? suggestedBranch;
  const { branches, headBranch } = useRepoBranches(repoPath, open);
  const showIssuePicker = linearIssues.length > 0 || availableForgeIssues.length > 0;

  useEffect(() => {
    if (!open) return;
    setRoles(useSettings.getState().orchestraRoles);
    setBranchEdit(null);
    setBranchId(shortId());
    setBaseBranch(null);
    setIssueChoice('__none');
    presetApplied.current = false;
    setForgeBody(null);
    setForgeBodyError(null);
    void ensureDetected();
    void ipc.orchestraSkillStatus().then((s) => {
      setSkillInstalled(s.installed);
      setInstallSkill(!s.installed);
    });
    void ipc.cliStatus().then(setCli).catch(() => setCli(null));
  }, [open, ensureDetected]);

  useEffect(() => {
    if (!open) return;
    void useForge.getState().load();
  }, [open]);

  useEffect(() => {
    if (!open || !linearProject) return;
    void useLinear.getState().loadIssues(linearProject.id);
  }, [open, linearProject?.id]);

  useEffect(() => {
    if (!open || issueChoice !== '__none' || !presetIssue || presetApplied.current) return;
    if (presetIssue.kind === 'linear') {
      if (!linearIssues.some((issue) => issue.id === presetIssue.id)) return;
      presetApplied.current = true;
      setIssueChoice(`linear:${presetIssue.id}`);
      return;
    }
    if (!availableForgeIssues.some((issue) => String(issue.number) === presetIssue.id)) return;
    presetApplied.current = true;
    setIssueChoice(`forge:${presetIssue.id}`);
  }, [open, issueChoice, presetIssue?.kind, presetIssue?.id, linearIssues, availableForgeIssues]);

  useEffect(() => {
    const number = selectedForge?.number ?? null;
    if (!open || number === null || !forgeRepoPath || !forgeRemote) {
      setForgeBody(null);
      setForgeBodyError(null);
      setForgeBodyLoading(false);
      return;
    }
    const provider = forgeProviderFor(forgeRepoPath, forgeRemote);
    if (!provider?.supportsIssues) return;
    let cancelled = false;
    setForgeBody(null);
    setForgeBodyError(null);
    setForgeBodyLoading(true);
    void provider.getIssue(number).then(
      (detail) => {
        if (cancelled) return;
        setForgeBody({ number, body: detail.body });
        setForgeBodyLoading(false);
      },
      (error) => {
        if (cancelled) return;
        setForgeBodyError(errorMessage(error));
        setForgeBodyLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, selectedForge?.number, forgeRepoPath, forgeRemote]);

  const canStart =
    !busy &&
    !!repoPath &&
    !forgeBodyLoading &&
    composedTask.length > 0 &&
    detected.length > 0 &&
    (!useWorktree || branchNameError(branch) === null);

  const start = async () => {
    if (!repoPath || !canStart) return;
    setBusy(true);
    try {
      await startOrchestrator({
        task: composedTask,
        repoPath,
        roles,
        issue: issueRef,
        installSkill: installSkill && !skillInstalled,
        worktreeBranch: useWorktree ? branch.trim() : null,
        worktreeBase: useWorktree ? baseBranch : null,
      });
      if (selectedLinear && linearRepoPath) {
        const trackBranch = useWorktree ? branch.trim() : (repo?.headBranch ?? '');
        const recordBranchMapping = Boolean(
          trackBranch && (useWorktree || !isLikelyDefaultBranch(trackBranch)),
        );
        notifyLinearWorkStarted(selectedLinear, linearRepoPath, trackBranch, { recordBranchMapping });
      }
      setTask('');
      setIssueChoice('__none');
      closeDialog();
      toast.success('Orchestrator deployed', {
        description: 'Answer its questions in the terminal. It will bring you a battleplan.',
      });
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const installCli = async () => {
    try {
      setCli(await ipc.cliInstall());
      toast.success('gitmoire command installed. New terminals pick it up.');
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-h-[90%] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Swords className="size-4" /> Orchestrator
          </DialogTitle>
          <DialogDescription>
            Pick an issue or describe the task, then add anything the issue does not cover. The orchestrator
            will question you, draw a battleplan for your approval, then deploy agents into their own worktrees.
          </DialogDescription>
        </DialogHeader>

        {showIssuePicker && (
          <div className="mb-3 flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted">Issue</span>
              <span className="text-[11px] text-faint">Optional — delivered with your instructions</span>
            </div>
            <Select value={issueChoice} onValueChange={setIssueChoice}>
              <SelectTrigger className="h-9">
                <SelectValue placeholder="No issue — custom task only" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none">No issue — custom task only</SelectItem>
                {linearIssues.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>Linear{linearProject ? ` · ${linearProject.name}` : ''}</SelectLabel>
                    {linearIssues.map((issue) => (
                      <SelectItem key={issue.id} value={`linear:${issue.id}`}>
                        <span className="font-mono">{issue.identifier}</span>
                        <span className="ml-2">{issue.title}</span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {availableForgeIssues.length > 0 && (
                  <SelectGroup>
                    <SelectLabel>
                      {forgeRemote ? forgeLabel(forgeRemote.kind) : 'Repository'}
                      {forgeRemote ? ` · ${forgeRemote.owner}/${forgeRemote.repo}` : ''}
                    </SelectLabel>
                    {availableForgeIssues.map((issue) => (
                      <SelectItem key={issue.number} value={`forge:${issue.number}`}>
                        <span className="font-mono">#{issue.number}</span>
                        <span className="ml-2">{issue.title}</span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </Select>
            {selectedLinear && (
              <p className="text-[11px] text-faint [overflow-wrap:anywhere]">
                {selectedLinear.identifier} · {linearPriorityLabel(selectedLinear.priority)}
                {selectedLinear.stateName ? ` · ${selectedLinear.stateName}` : ''} — its text is included
                before your instructions.
              </p>
            )}
            {selectedForge && (
              <p className="text-[11px] text-faint [overflow-wrap:anywhere]">
                #{selectedForge.number} —{' '}
                {forgeBodyLoading
                  ? 'loading its description…'
                  : forgeBodyError
                    ? 'the description could not be loaded, the title and labels are still included.'
                    : 'its text is included before your instructions.'}
              </p>
            )}
            {linearProject && linearHasKey === false && (
              <p className="text-[11px] text-faint">Connect Linear in Settings → Issues to pick your issues here.</p>
            )}
            {linearProject && linearError && (
              <button
                type="button"
                className="w-fit text-left text-[11px] text-muted underline-offset-2 hover:underline"
                onClick={() => void useLinear.getState().loadIssues(linearProject.id)}
              >
                Could not load Linear issues. Retry
              </button>
            )}
            {linearLoading && linearIssues.length === 0 && (
              <span className="text-[11px] text-faint">Loading Linear issues…</span>
            )}
            {forgeHere && forgeAccount && forgeIssuesError && (
              <p className="text-[11px] text-faint">Repository issues are unavailable right now.</p>
            )}
          </div>
        )}

        <div className="flex items-baseline justify-between gap-2">
          <span className="text-xs text-muted">{issuePrompt ? 'Additional instructions' : 'Task'}</span>
          <span className="text-[11px] text-faint">
            {issuePrompt ? 'Optional — appended to the issue' : 'What should the orchestrator deliver?'}
          </span>
        </div>
        <Textarea
          autoFocus
          rows={7}
          className="mt-1.5"
          value={task}
          onChange={(e) => setTask(e.target.value)}
          placeholder={
            issuePrompt
              ? 'Constraints, files to touch, how to verify… anything the issue does not cover'
              : 'Add CSV export to the stats page… or ENG-482'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start();
          }}
        />

        <div className="mt-3 flex flex-col gap-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted">Provider and model per role</span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                (Object.keys(roles) as Array<keyof OrchestraRoles>).forEach((r) => saveDefaults(r, roles[r]));
                toast.success('Saved as your defaults');
              }}
            >
              Save as defaults
            </Button>
          </div>
          <RolePicker value={roles} onChange={(role, patch) => setRoles((r) => ({ ...r, [role]: { ...r[role], ...patch } }))} />
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">Repository</span>
            <span className="truncate font-mono text-[11px] text-faint">{repoPath ?? 'open a repository first'}</span>
          </div>
          {detected.length === 0 && (
            <p className="rounded-md border border-dashed border-border-subtle px-3 py-2 text-[11px] text-faint">
              No AI CLI detected. Install one, then use Add agent → Scan again.
            </p>
          )}
          {cli === null && (
            <div className="flex items-center justify-between gap-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-[11px]">
              <span>Agents talk to each other through the gitmoire command, which is not installed yet.</span>
              <Button size="sm" variant="secondary" onClick={() => void installCli()}>
                Install
              </Button>
            </div>
          )}
          <WorktreeOption
            checked={useWorktree}
            onCheckedChange={setUseWorktree}
            branch={branch}
            onBranchChange={setBranchEdit}
            disabled={busy}
            branches={branches}
            base={baseBranch}
            onBaseChange={setBaseBranch}
            currentBranch={headBranch}
          />
          <label className="flex items-center gap-2 text-muted">
            <Checkbox
              checked={installSkill && !skillInstalled}
              disabled={skillInstalled}
              onCheckedChange={(v) => setInstallSkill(v === true)}
            />
            {skillInstalled
              ? 'gitmoire-orchestration skill is installed for Claude Code'
              : 'Install the gitmoire-orchestration skill to ~/.claude/skills'}
          </label>
        </div>

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button variant="secondary" onClick={closeDialog}>
            Cancel
          </Button>
          <Button onClick={() => void start()} disabled={!canStart}>
            {busy ? <Spinner /> : <Swords className="size-3.5" />} {busy && useWorktree ? 'Creating worktree…' : 'Deploy orchestrator'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
