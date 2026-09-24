import { toast } from 'sonner';
import { useRepo } from './store';
import { useUi } from '@/features/ui/store';
import { killTerminalSession } from '@/features/terminal/sessions';

export function closeRepo(path: string): void {
  const ui = useUi.getState();
  const repo = useRepo.getState();
  const remaining = ui.repoTabs.filter((tab) => tab !== path);
  ui.closeRepoTab(path);
  killTerminalSession(path);
  if (repo.repo?.path !== path) return;
  const fallback = remaining[remaining.length - 1];
  if (fallback) {
    void repo.open(fallback).catch((error) => {
      toast.error(`Could not open: ${(error as { message?: string }).message ?? error}`);
      ui.closeRepoTab(fallback);
      killTerminalSession(fallback);
    });
  } else {
    repo.close();
  }
}
