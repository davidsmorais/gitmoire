import { useEffect, useState } from 'react';
import { GitBranch, Swords } from 'lucide-react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Spinner,
  Textarea,
} from '@darkmagicstudios/design-system';
import { useUi } from '@/features/ui/store';
import { AgentModelPicker, type AgentModelChoice } from './AgentModelPicker';
import { approvePlan, rejectPlan, rolesForRun } from './engine';
import { workerBranch } from './prompts';
import { resolveChoice } from './roles';
import { useOrchestra } from './store';
import type { PlanTask } from './types';

export function BattleplanDialog() {
  const open = useUi((s) => s.dialog === 'battleplan');
  const closeDialog = useUi((s) => s.closeDialog);
  const pending = useOrchestra((s) => s.pendingPlans[0] ?? null);
  const [feedback, setFeedback] = useState('');
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, AgentModelChoice>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setFeedback('');
    setSkipped({});
    setOverrides({});
  }, [pending?.messageId]);

  useEffect(() => {
    if (open && !pending) closeDialog();
  }, [open, pending, closeDialog]);

  if (!pending) return null;
  const { plan } = pending;
  const kept = plan.tasks.filter((t) => !skipped[t.id]);
  const developer = rolesForRun(pending.run).developer;
  const choiceFor = (task: PlanTask): AgentModelChoice =>
    overrides[task.id] ?? resolveChoice(developer, { agent: task.agent, model: task.model });
  const setChoice = (task: PlanTask, patch: Partial<AgentModelChoice>) =>
    setOverrides((s) => ({ ...s, [task.id]: { ...choiceFor(task), ...patch } }));

  const deploy = async () => {
    setBusy(true);
    try {
      const keptIds = new Set(kept.map((t) => t.id));
      const trimmed = {
        ...plan,
        tasks: kept.map((t) => {
          const choice = choiceFor(t);
          return {
            ...t,
            agent: choice.agent || null,
            model: choice.model || null,
            dependsOn: t.dependsOn.filter((d) => keptIds.has(d)),
          };
        }),
      };
      const started = await approvePlan(pending, trimmed);
      toast.success(`Deployed ${started.length} agent${started.length === 1 ? '' : 's'}`);
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  const reject = async () => {
    setBusy(true);
    try {
      await rejectPlan(pending, feedback);
      toast.info('Sent back to the orchestrator');
      closeDialog();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeDialog()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Swords className="size-4" /> Battleplan
          </DialogTitle>
          <DialogDescription>
            {plan.summary || 'The orchestrator proposes this split. Nothing starts until you approve.'}
          </DialogDescription>
        </DialogHeader>

        <ul className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
          {plan.tasks.map((task) => {
            const off = !!skipped[task.id];
            const choice = choiceFor(task);
            return (
              <li
                key={task.id}
                className="rounded-lg border border-border-subtle bg-surface-raised/40 p-3 text-xs data-[off=true]:opacity-40"
                data-off={off}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] text-primary">{task.id}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{task.title}</span>
                  {task.agent && <Badge>{task.agent}</Badge>}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSkipped((s) => ({ ...s, [task.id]: !s[task.id] }))}
                  >
                    {off ? 'Include' : 'Skip'}
                  </Button>
                </div>
                <p className="mt-1.5 whitespace-pre-wrap leading-relaxed text-muted">{task.prompt}</p>
                <div className="mt-2 flex flex-col gap-1">
                  <span className="text-[10px] text-faint">Agent and model for this step</span>
                  <AgentModelPicker
                    label={`${task.id} step`}
                    value={choice}
                    onChange={(patch) => setChoice(task, patch)}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px] text-faint">
                  <span className="flex items-center gap-1">
                    <GitBranch className="size-3" />
                    {task.isolated ? workerBranch(pending.run, task) : 'shared checkout'}
                  </span>
                  {task.dependsOn.length > 0 && <span>after {task.dependsOn.join(', ')}</span>}
                </div>
              </li>
            );
          })}
        </ul>

        <Textarea
          rows={2}
          value={feedback}
          onChange={(e) => setFeedback(e.target.value)}
          placeholder="Not right? Tell the orchestrator what to change…"
        />

        <div className="flex justify-end gap-2 border-t border-border-subtle pt-3">
          <Button variant="secondary" onClick={() => void reject()} disabled={busy}>
            Send back
          </Button>
          <Button onClick={() => void deploy()} disabled={busy || kept.length === 0}>
            {busy ? <Spinner /> : <Swords className="size-3.5" />} Deploy {kept.length} agent
            {kept.length === 1 ? '' : 's'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
