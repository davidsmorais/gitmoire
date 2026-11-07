import type { DiscoveredRepo } from '@darkmagicstudios/core';
import { useProjects } from '@/features/home/projectsStore';
import { useSettings } from '@/features/settings/store';

export function plannedDirectoryAssignments(
  discoveries: readonly Pick<DiscoveredRepo, 'path' | 'directoryId'>[],
  defaults: Record<string, string>,
  assignments: Record<string, string>,
  groupIds: ReadonlySet<string>,
  applied: Record<string, string> = {},
): Record<string, string> {
  const planned: Record<string, string> = {};
  for (const repo of discoveries) {
    const groupId = defaults[repo.directoryId];
    if (!groupId || !groupIds.has(groupId)) continue;
    if (repo.path in assignments || repo.path in applied) continue;
    planned[repo.path] = groupId;
  }
  return planned;
}

export function applyDirectoryDefaultGroups(): void {
  const { discoveries } = useProjects.getState();
  const {
    directoryDefaultGroups,
    directoryGroupApplied,
    repoGroupAssignments,
    repositoryGroups,
    assignReposToGroups,
  } = useSettings.getState();
  const planned = plannedDirectoryAssignments(
    discoveries,
    directoryDefaultGroups,
    repoGroupAssignments,
    new Set(repositoryGroups.map((group) => group.id)),
    directoryGroupApplied,
  );
  if (Object.keys(planned).length > 0) assignReposToGroups(planned);
}
