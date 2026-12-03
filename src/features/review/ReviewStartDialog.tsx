import { useEffect, useMemo, useState } from 'react';
import { Bot, GitBranch, GitPullRequest, MessageSquare, RefreshCw, SearchCheck, TriangleAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import {
  DEFAULT_REVIEW_PRESET_ID,
  reviewPresets,
  type ReviewTarget,
} from '@darkmagicstudios/core';
import { useRepo } from '@/features/repository/store';
import { useForge } from '@/features/forge/store';
import { useSettings } from '@/features/settings/store';
import { useReview } from './store';
import type { ReviewSession } from './types';

export function ReviewStartDialog() {
  const open = useReview((s) => s.startOpen);
  const preset = useReview((s) => s.startPreset);
  const closeStart = useReview((s) => s.closeStart);
  const startReview = useReview((s) => s.startReview);
  const agents = useReview((s) => s.agents);
  const agentsLoading = useReview((s) => s.agentsLoading);
  const agentsError = useReview((s) => s.agentsError);
  const loadAgents = useReview((s) => s.loadAgents);
  const loadDrafts = useReview((s) => s.loadDrafts);
  const openSavedSession = useReview((s) => s.openSavedSession);
  const repo = useRepo((s) => s.repo);
  const branches = useRepo((s) => s.branches);
  const hasForgeAccount = useForge((s) => s.hasAccount);
  const customPresets = useSettings((s) => s.reviewPresets);
  const lastAgent = useSettings((s) => s.reviewAgent);
  const lastPreset = useSettings((s) => s.reviewPresetId);

  const presets = useMemo(() => reviewPresets(customPresets), [customPresets]);
  const localBranches = useMemo(() => branches.filter((branch) => !branch.isRemote), [branches]);
  const headBranch = localBranches.find((branch) => branch.isHead)?.name ?? '';
  const baseOptions = useMemo(
    () => localBranches.filter((branch) => branch.name !== headBranch),
    [localBranches, headBranch],
  );

  const [agentId, setAgentId] = useState('');
  const [presetId, setPresetId] = useState(lastPreset || DEFAULT_REVIEW_PRESET_ID);
  const [base, setBase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<ReviewSession | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setBusy(false);
    setPresetId(
      presets.some((preset) => preset.id === lastPreset)
        ? lastPreset
        : DEFAULT_REVIEW_PRESET_ID,
    );
    void loadAgents().then((found) => {
      setAgentId((current) => {
        if (current && found.some((agent) => agent.id === current)) return current;
        if (lastAgent && found.some((agent) => agent.id === lastAgent)) return lastAgent;
        return found[0]?.id ?? '';
      });
    });
  }, [open, lastAgent, lastPreset, loadAgents, presets]);

  useEffect(() => {
    if (!open) return;
    const preferred =
      preset?.base && baseOptions.some((branch) => branch.name === preset.base)
        ? preset.base
        : baseOptions[0]?.name ?? '';
    setBase((current) => {
      if (current && baseOptions.some((branch) => branch.name === current)) return current;
      return preferred;
    });
  }, [open, preset?.base, baseOptions]);

  useEffect(() => {
    if (!open || !repo) {
      setSaved(null);
      return;
    }
    let key: string | null = null;
    if (preset?.kind === 'pullRequest' && preset.pullRequest) {
      key = `pr:${preset.pullRequest.number}`;
    } else if (preset?.kind === 'branch' && base && headBranch) {
      key = `branch:${base}...${headBranch}`;
    } else if (preset?.kind === 'working') {
      key = 'working';
    }
    if (!key) {
      setSaved(null);
      return;
    }
    let cancelled = false;
    void loadDrafts(repo.path).then(() => {
      if (cancelled) return;
      const found =
        useReview.getState().saved[repo.path]?.find((session) => session.target.key === key) ?? null;
      setSaved(found);
    });
    return () => {
      cancelled = true;
    };
  }, [open, preset, repo, base, headBranch, loadDrafts]);

  if (!open || !preset || !repo) return null;

  const isPullRequest = preset.kind === 'pullRequest';
  const localOnly = !isPullRequest;
  const title = isPullRequest
    ? 'Review a pull request with an agent'
    : preset.kind === 'branch'
      ? 'Review a branch with an agent'
      : 'Review your changes with an agent';

  const buildTarget = (): ReviewTarget | null => {
    if (isPullRequest && preset.pullRequest) {
      return {
        kind: 'pullRequest',
        key: `pr:${preset.pullRequest.number}`,
        label: preset.label ?? `Pull request #${preset.pullRequest.number}`,
        headSha: preset.pullRequest.headSha,
        pullRequest: {
          number: preset.pullRequest.number,
          url: preset.pullRequest.url,
          baseBranch: preset.pullRequest.baseBranch,
          sourceBranch: preset.pullRequest.sourceBranch,
        },
      };
    }
    if (preset.kind === 'branch') {
      if (!base || !headBranch) return null;
      return {
        kind: 'branch',
        key: `branch:${base}...${headBranch}`,
        label: `${base}...${headBranch}`,
        headSha: repo.headOid ?? '',
        base,
        head: headBranch,
      };
    }
    return {
      kind: 'working',
      key: 'working',
      label: 'Working changes',
      headSha: repo.headOid ?? '',
    };
  };

  const submit = async () => {
    const target = buildTarget();
    if (!target) {
      setError('Pick a base branch to compare against.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await startReview({ target, agentId, presetId });
    } catch (err) {
      setError((err as { message?: string }).message ?? String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && closeStart()}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <SearchCheck className="size-4 text-primary" />
            {title}
          </DialogTitle>
          <DialogDescription>
            A local CLI agent reads the diff and returns draft findings. Nothing is posted until you
            approve it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5 rounded-md border border-border-subtle bg-surface p-3">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Target</span>
            {isPullRequest && preset.pullRequest ? (
              <div className="flex min-w-0 items-center gap-2 text-sm">
                <GitPullRequest className="size-4 shrink-0 text-info" />
                <span className="min-w-0 flex-1 truncate">
                  {preset.label ?? `Pull request #${preset.pullRequest.number}`}
                </span>
                <Badge tone="info">#{preset.pullRequest.number}</Badge>
              </div>
            ) : preset.kind === 'branch' ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <GitBranch className="size-4 shrink-0 text-primary" />
                <span className="font-mono text-xs text-muted">{headBranch || 'HEAD'}</span>
                <span className="text-faint">against</span>
                <Select value={base} onValueChange={setBase}>
                  <SelectTrigger className="h-8 w-48">
                    <SelectValue placeholder="Base branch" />
                  </SelectTrigger>
                  <SelectContent>
                    {baseOptions.map((branch) => (
                      <SelectItem key={branch.name} value={branch.name}>
                        {branch.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-sm">
                <GitBranch className="size-4 shrink-0 text-info" />
                <span>Working changes</span>
                <span className="text-xs text-faint">staged and unstaged</span>
              </div>
            )}
            {localOnly && (
              <span className="text-[11px] leading-relaxed text-faint">
                Local-only review. Findings stay in gitmoire and cannot be posted to a provider.
              </span>
            )}
            {isPullRequest && !hasForgeAccount && (
              <span className="text-[11px] leading-relaxed text-warn">
                Connect a hosting account for this remote before running, or the diff fetch will fail.
              </span>
            )}
          </div>

          {saved && saved.findings.length > 0 && (
            <div className="flex items-center gap-2 rounded-md border border-primary/30 bg-primary/5 p-2.5 text-xs">
              <MessageSquare className="size-3.5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 text-muted">
                {saved.findings.filter((finding) => finding.status === 'draft').length} saved draft
                {saved.findings.filter((finding) => finding.status === 'draft').length === 1 ? '' : 's'} from{' '}
                {new Date(saved.updatedAt).toLocaleDateString()}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-6 px-1.5 text-[11px]"
                onClick={() => openSavedSession(saved)}
              >
                Open drafts
              </Button>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Agent</span>
            {agentsLoading ? (
              <div className="flex items-center gap-2 text-xs text-faint">
                <Spinner className="size-3.5" />
                Detecting installed agents…
              </div>
            ) : agents.length === 0 ? (
              <div className="flex flex-col gap-2 rounded-md border border-dashed border-border p-3 text-xs">
                <div className="flex items-center gap-2 text-warn">
                  <TriangleAlert className="size-3.5" />
                  No local CLI agents found.
                </div>
                <p className="text-muted">
                  Install Claude Code, Codex, Gemini CLI, OpenCode, Cursor CLI or Antigravity, then rescan.
                </p>
                {agentsError && <p className="text-danger [overflow-wrap:anywhere]">{agentsError}</p>}
                <Button
                  variant="secondary"
                  size="sm"
                  className="self-start"
                  onClick={() => void loadAgents(true)}
                >
                  <RefreshCw className="size-3" /> Rescan
                </Button>
              </div>
            ) : (
              <Select value={agentId} onValueChange={setAgentId}>
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Pick an agent" />
                </SelectTrigger>
                <SelectContent>
                  {agents.map((agent) => (
                    <SelectItem key={agent.id} value={agent.id}>
                      <span className="flex items-center gap-2">
                        <Bot className="size-3.5 text-primary" />
                        {agent.label}
                        {agent.version && <span className="text-faint">{agent.version}</span>}
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-faint">Preset</span>
            <Select value={presetId} onValueChange={setPresetId}>
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {presets.map((option) => (
                  <SelectItem key={option.id} value={option.id}>
                    {option.label}
                    {!option.builtIn && <span className="text-faint">custom</span>}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className={cn('text-[11px] leading-relaxed text-faint', !agentId && 'text-warn')}>
              {presets.find((entry) => entry.id === presetId)?.instructions}
            </p>
            <span className="text-[11px] text-faint">
              Custom presets live in Settings → AI → Agent review presets.
            </span>
          </div>

          {error && <p className="text-xs text-danger [overflow-wrap:anywhere]">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="secondary" onClick={closeStart} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !agentId || !presetId}>
            {busy ? <Spinner className="text-primary-foreground" /> : <SearchCheck className="size-3.5" />}
            {busy ? 'Preparing…' : 'Start review'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}


