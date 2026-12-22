const SLUG_MAX = 48;

export function slugifyTaskTitle(title: string): string {
  const normalized = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
  return normalized || 'task';
}

export function taskSlugWithCollisionBase(title: string, seen: Set<string>): string {
  const base = slugifyTaskTitle(title);
  if (!seen.has(base)) {
    seen.add(base);
    return base;
  }
  let index = 2;
  while (index < 10_000) {
    const suffix = `-${index}`;
    const trimmed = base.slice(0, Math.max(1, SLUG_MAX - suffix.length)).replace(/-+$/g, '');
    const candidate = `${trimmed}${suffix}`;
    if (!seen.has(candidate)) {
      seen.add(candidate);
      return candidate;
    }
    index += 1;
  }
  const fallback = `${base}-${Date.now()}`;
  seen.add(fallback);
  return fallback.slice(0, SLUG_MAX * 2);
}
