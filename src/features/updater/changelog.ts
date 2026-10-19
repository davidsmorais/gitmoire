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

export function findChangelogEntry(
  entries: ChangelogEntry[],
  version: string | null,
): ChangelogEntry | null {
  if (!version || !version.trim()) return null;
  const wanted = normalizeVersion(version);
  return entries.find((entry) => normalizeVersion(entry.version) === wanted) ?? null;
}
