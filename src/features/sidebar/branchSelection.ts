export function rangeSelection(
  ordered: readonly string[],
  anchor: string | null,
  target: string,
): { names: string[]; anchor: string } {
  const targetIndex = ordered.indexOf(target);
  if (targetIndex < 0) return { names: [target], anchor: target };
  if (anchor === null) return { names: [target], anchor: target };
  const anchorIndex = ordered.indexOf(anchor);
  if (anchorIndex < 0) return { names: [target], anchor: target };
  const [from, to] =
    anchorIndex < targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
  return { names: ordered.slice(from, to + 1), anchor };
}

export function toggleSelection(current: ReadonlySet<string>, name: string): Set<string> {
  const next = new Set(current);
  if (next.has(name)) next.delete(name);
  else next.add(name);
  return next;
}

export function collectFolderBranches(branches: readonly { name: string }[], folder: string): string[] {
  const prefix = `${folder}/`;
  return branches.filter((b) => b.name.startsWith(prefix)).map((b) => b.name);
}
