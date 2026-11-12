import { useRepo } from '@/features/repository/store';
import { useGraph } from '@/features/graph/store';
import { refreshWorkingStat } from './useWorkingStat';

export async function refreshAgentGit(repoPath: string): Promise<void> {
  await refreshWorkingStat(repoPath);
  const repo = useRepo.getState();
  if (repo.repo?.path !== repoPath) return;
  await repo.refresh().catch(() => undefined);
  try {
    await useGraph.getState().reload(repoPath);
  } catch {
    return;
  }
}
