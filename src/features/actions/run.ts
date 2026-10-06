import { toast } from 'sonner';
import { confirmDialog } from '@/components/confirm';
import { ipc } from '@/core/ipc';
import { failToast } from '@/shared/copy';
import { useAgents } from '@/features/agents/store';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import type { CustomAction } from '@/features/settings/store';
import { expandActionArgs, type ActionVariables } from './expand';

export function actionVariables(): ActionVariables {
  const repo = useRepo.getState().repo;
  const status = useRepo.getState().status;
  const selected = useUi.getState().selectedFile;
  return {
    repo: repo?.path ?? '',
    branch: status?.branch ?? repo?.headBranch ?? '',
    sha: repo?.headOid ?? '',
    file: selected?.path ?? null,
  };
}

export function actionCwd(action: CustomAction): string {
  const repo = useRepo.getState().repo;
  if (!repo) return '';
  return action.cwdMode === 'repo' ? repo.mainPath ?? repo.path : repo.path;
}

function outputExcerpt(stdout: string, stderr: string): string {
  const text = [stdout, stderr].filter(Boolean).join('\n').trim();
  if (!text) return 'No output';
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

export async function runCustomAction(action: CustomAction): Promise<void> {
  const repo = useRepo.getState().repo;
  if (!repo) return;
  const args = expandActionArgs(action.args, actionVariables());
  const cwd = actionCwd(action);

  if (action.confirm) {
    const command = [action.command, ...args].join(' ');
    const ok = await confirmDialog({
      title: `Run “${action.label}”?`,
      description: `This runs in ${cwd}:\n${command}`,
      confirmLabel: 'Run',
      destructive: true,
    });
    if (!ok) return;
  }

  if (action.runIn === 'background') {
    try {
      const result = await ipc.actionRunBackground(cwd, action.command, args, 120_000);
      const excerpt = outputExcerpt(result.stdout, result.stderr);
      if (result.status === 0) {
        toast.success(`“${action.label}” finished`, { description: excerpt });
      } else {
        toast.error(`“${action.label}” exited with code ${result.status}`, { description: excerpt });
      }
    } catch (error) {
      failToast(action.label, error);
    }
    return;
  }

  useAgents.getState().focusOrOpenAgent(repo.path, {
    name: action.label,
    program: action.command,
    args,
    commandId: `action:${action.id}`,
    icon: action.icon || undefined,
  });
}
