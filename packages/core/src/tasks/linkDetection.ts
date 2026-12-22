import type { TaskBranchMapping } from './types';

export interface TaskLinkPatternProvider {
  id: string;
  idPattern?: RegExp;
}

export interface ResolvedTaskLink {
  provider: string;
  taskId: string;
  key: string | null;
  source: 'mapping' | 'pattern';
}

function extractKeys(text: string, pattern: RegExp): string[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  const matches: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const token = match[1] ?? match[0];
    if (token) matches.push(token);
  }
  return matches;
}

export function resolveTaskFromBranchName(
  branch: string,
  mappingForBranch: TaskBranchMapping | null | undefined,
  providers?: TaskLinkPatternProvider[],
): ResolvedTaskLink | null {
  if (mappingForBranch?.provider && mappingForBranch.taskId) {
    return {
      provider: mappingForBranch.provider,
      taskId: mappingForBranch.taskId,
      key: mappingForBranch.key,
      source: 'mapping',
    };
  }
  if (providers?.length) {
    return resolveTaskFromText(branch, providers, () => null);
  }
  return null;
}

export function resolveTaskFromText(
  text: string,
  providers: TaskLinkPatternProvider[],
  mappingLookup: (provider: string, key: string) => TaskBranchMapping | null | undefined,
): ResolvedTaskLink | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  for (const provider of providers) {
    if (!provider.idPattern) continue;
    const keys = extractKeys(trimmed, provider.idPattern);
    for (const key of keys) {
      const mapped = mappingLookup(provider.id, key);
      if (mapped?.taskId) {
        return {
          provider: mapped.provider,
          taskId: mapped.taskId,
          key: mapped.key ?? key,
          source: 'mapping',
        };
      }
    }
  }
  const patternHits: ResolvedTaskLink[] = [];
  for (const provider of providers) {
    if (!provider.idPattern) continue;
    for (const key of extractKeys(trimmed, provider.idPattern)) {
      patternHits.push({ provider: provider.id, taskId: key, key, source: 'pattern' });
    }
  }
  const uniqueProviders = new Set(patternHits.map((hit) => `${hit.provider}\0${hit.key}`));
  if (patternHits.length === 1) return patternHits[0];
  if (uniqueProviders.size === 1 && patternHits.length > 1) return patternHits[0];
  return null;
}
