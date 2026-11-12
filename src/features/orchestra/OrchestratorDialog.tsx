import { useEffect, useMemo, useState } from 'react';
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
  Spinner,
  Textarea,
} from '@darkmagicstudios/design-system';
import { ipc, type CliToolStatus } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { useAgents } from '@/features/agents/store';
import { useSettings } from '@/features/settings/store';
import { WorktreeOption } from '@/features/worktrees/WorktreeOption';
import { useWorktreeOption } from '@/features/worktrees/useWorktreeOption';
import { useRepoBranches } from '@/features/worktrees/useRepoBranches';
import { branchNameError, shortId, suggestOrchestratorBranch } from '@/features/worktrees/agentBranchName';
import { startOrchestrator } from './engine';
import { RolePicker } from './RolePicker';
import type { OrchestraRoles } from './roles';

export function OrchestratorDialog() {
  const open = useUi((s) => s.dialog === 'orchestrator');
  const closeDialog = useUi((s) => s.closeDialog);
  const repoPathOpen = useRepo((s) => s.repo?.path ?? null);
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
  const suggestedBranch = useMemo(() => suggestOrchestratorBranch(task, branchId), [task, branchId]);
  const branch = branchEdit ?? suggestedBranch;
  const { branches, headBranch } = useRepoBranches(repoPath, open);

  useEffect(() => {
    if (!open) return;
    setRoles(useSettings.getState().orchestraRoles);
    setBranchEdit(null);
    setBranchId(shortId());
    setBaseBranch(null);
    void ensureDetected();
    void ipc.orchestraSkillStatus().then((s) => {
      setSkillInstalled(s.installed);
      setInstallSkill(!s.installed);
    });
    void ipc.cliStatus().then(setCli).catch(() => setCli(null));
  }, [open, ensureDetected]);

  const canStart = !busy && !!repoPath && task.trim().length > 0 && detected.length > 0 && (!useWorktree || branchNameError(branch) === null);

  const start = async () => {
    if (!repoPath || !canStart) return;
    setBusy(true);
    try {
      await startOrchestrator({
        task,
        repoPath,
        roles,
        installSkill: installSkill && !skillInstalled,
        worktreeBranch: useWorktree ? branch.trim() : null,
        worktreeBase: useWorktree ? baseBranch : null,
      });
      setTask('');
      closeDialog();
      toast.success('Orchestrator deployed', {
        description: 'Answer its questions in the terminal. It will bring you a battleplan.',
      });
    } catch (error) {
      toast.error((error as { message?: string }).message ?? String(error));
    } finally {
      setBusy(false);
    }
  };

  const installCli = async () => {
    try {
      setCli(await ipc.cliInstall());
      toast.success('gitmoire command installed. New terminals pick it up.');
    } catch (error) {
      toast.error((error as { message?: string }).message ?? String(error));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Swords className="size-4" /> Orchestrator
          </DialogTitle>
          <DialogDescription>
            Describe the task, or paste a Linear issue ID or URL. The orchestrator will question you, draw a
            battleplan for your approval, then deploy agents into their own worktrees.
          </DialogDescription>
        </DialogHeader>

        <Textarea
          autoFocus
          rows={7}
          value={task}
          onChange={(e) => setTask(e.target.value)}
          placeholder="Add CSV export to the stats page… or ENG-482"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start();
          }}
        />

        <div className="flex flex-col gap-2 text-xs">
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
