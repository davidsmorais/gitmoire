const FIELD = /\{\{\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*\}\}/g;
const EMPTY_GROUPS = /\(\s*\)|\[\s*\]|\{\s*\}/g;

export const QUICK_COMMIT_BUILTINS = ['branch', 'author', 'date'] as const;

export type QuickCommitBuiltin = (typeof QUICK_COMMIT_BUILTINS)[number];

export function extractQuickCommitFields(summary: string, body: string): string[] {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const text of [summary, body]) {
    FIELD.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = FIELD.exec(text)) !== null) {
      const key = match[1].toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        ordered.push(key);
      }
    }
  }
  FIELD.lastIndex = 0;
  return ordered;
}

export function hasQuickCommitFields(summary: string, body: string): boolean {
  FIELD.lastIndex = 0;
  const found = FIELD.test(summary) || FIELD.test(body);
  FIELD.lastIndex = 0;
  return found;
}

export function fillQuickCommitTemplate(
  text: string,
  values: Record<string, string>,
): string {
  const normalized = new Map<string, string>();
  for (const [rawKey, rawValue] of Object.entries(values)) {
    normalized.set(rawKey.trim().toLowerCase(), (rawValue ?? '').trim());
  }
  FIELD.lastIndex = 0;
  const replaced = text.replace(FIELD, (_token, name: string) => {
    return normalized.get(String(name).toLowerCase()) ?? '';
  });
  FIELD.lastIndex = 0;
  return replaced
    .replace(EMPTY_GROUPS, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function fillQuickCommit(
  summary: string,
  body: string,
  values: Record<string, string>,
): { summary: string; body: string } {
  return {
    summary: fillQuickCommitTemplate(summary, values),
    body: fillQuickCommitTemplate(body, values),
  };
}
