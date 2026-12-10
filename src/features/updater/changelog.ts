export interface ChangelogEntry {
  version: string;
  date: string | null;
  body: string;
}

const HEADER_PATTERN = /^## \[([^\]]+)\]\s*(?:[—–-]\s*(.+?))?\s*$/;

export function parseChangelog(markdown: string): ChangelogEntry[] {
  const entries: ChangelogEntry[] = [];
  let pending: { version: string; date: string | null; lines: string[] } | null = null;
  const flush = () => {
    if (!pending) return;
    const body = pending.lines.join('\n').trim();
    if (pending.version.toLowerCase() !== 'unreleased' && body.length > 0) {
      entries.push({ version: pending.version, date: pending.date, body });
    }
    pending = null;
  };
  for (const line of markdown.split('\n')) {
    const match = HEADER_PATTERN.exec(line.trim());
    if (match) {
      flush();
      pending = { version: match[1].trim(), date: match[2]?.trim() || null, lines: [] };
    } else if (pending) {
      pending.lines.push(line);
    }
  }
  flush();
  return entries;
}

function normalizeVersion(input: string): string {
  return input.trim().replace(/^v/i, '');
}

export interface ChangelogMinorGroup {
  minor: string;
  entries: ChangelogEntry[];
}

export interface ChangelogMajorGroup {
  major: string;
  minors: ChangelogMinorGroup[];
}

const VERSION_PARTS = /^(\d+)\.(\d+)\.(\d+)/;

/** Descending semver order. Non-semver versions (if any) go last. */
function compareParts(a: string, b: string): number {
  if (a === 'other') return b === 'other' ? 0 : 1;
  if (b === 'other') return -1;
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (right[i] ?? 0) - (left[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Group releases into a major → minor → patch tree for display. Entries keep
 * the order they appear in the changelog (newest first) within each minor.
 */
export function groupChangelog(entries: ChangelogEntry[]): ChangelogMajorGroup[] {
  const majors = new Map<string, Map<string, ChangelogEntry[]>>();
  for (const entry of entries) {
    const parts = VERSION_PARTS.exec(normalizeVersion(entry.version));
    const major = parts?.[1] ?? 'other';
    const minor = parts ? `${parts[1]}.${parts[2]}` : 'other';
    const minors = majors.get(major) ?? new Map<string, ChangelogEntry[]>();
    minors.set(minor, [...(minors.get(minor) ?? []), entry]);
    majors.set(major, minors);
  }
  return [...majors.entries()]
    .sort(([a], [b]) => compareParts(a, b))
    .map(([major, minors]) => ({
      major,
      minors: [...minors.entries()]
        .sort(([a], [b]) => compareParts(a, b))
        .map(([minor, group]) => ({ minor, entries: group })),
    }));
}

export function findChangelogEntry(
  entries: ChangelogEntry[],
  version: string | null,
): ChangelogEntry | null {
  if (!version || !version.trim()) return null;
  const wanted = normalizeVersion(version);
  return entries.find((entry) => normalizeVersion(entry.version) === wanted) ?? null;
}
