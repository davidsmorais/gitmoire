export interface CoAuthor {
  name: string;
  email: string;
}

const CO_AUTHOR_LINE = /^co-authored-by:\s*(.+?)\s*<([^<>\s]+)>\s*$/i;

export function parseCoAuthors(body: string): CoAuthor[] {
  const seen = new Set<string>();
  const found: CoAuthor[] = [];
  for (const line of body.replace(/\r\n/g, '\n').split('\n')) {
    const match = CO_AUTHOR_LINE.exec(line.trim());
    if (!match) continue;
    const key = match[2].toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ name: match[1], email: match[2] });
  }
  return found;
}

export function formatCoAuthor(author: CoAuthor): string {
  return `Co-authored-by: ${author.name} <${author.email}>`;
}

export function stripCoAuthors(body: string): string {
  const kept = body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !CO_AUTHOR_LINE.test(line.trim()));
  while (kept.length > 0 && kept[kept.length - 1].trim() === '') kept.pop();
  return kept.join('\n');
}

export function setCoAuthors(body: string, authors: CoAuthor[]): string {
  const base = stripCoAuthors(body);
  if (authors.length === 0) return base;
  const trailers = authors.map(formatCoAuthor).join('\n');
  return base.length === 0 ? trailers : `${base}\n\n${trailers}`;
}

export interface AuthorCandidate extends CoAuthor {
  count: number;
}

export function collectAuthorCandidates(
  commits: ReadonlyArray<{ author: CoAuthor }>,
  options: { excludeEmail?: string | null; recent?: ReadonlyArray<CoAuthor> } = {},
): AuthorCandidate[] {
  const exclude = options.excludeEmail?.toLowerCase() ?? null;
  const byEmail = new Map<string, AuthorCandidate>();
  for (const commit of commits) {
    const email = commit.author.email.trim();
    const name = commit.author.name.trim();
    if (!email || !name) continue;
    const key = email.toLowerCase();
    if (key === exclude || key.includes('noreply@anthropic.com')) continue;
    const existing = byEmail.get(key);
    if (existing) existing.count += 1;
    else byEmail.set(key, { name, email, count: 1 });
  }
  const recentRank = new Map<string, number>();
  (options.recent ?? []).forEach((author, index) => recentRank.set(author.email.toLowerCase(), index));
  for (const author of options.recent ?? []) {
    const key = author.email.toLowerCase();
    if (key !== exclude && !byEmail.has(key)) byEmail.set(key, { ...author, count: 0 });
  }
  return [...byEmail.values()].sort((a, b) => {
    const ra = recentRank.get(a.email.toLowerCase());
    const rb = recentRank.get(b.email.toLowerCase());
    if (ra !== undefined && rb !== undefined) return ra - rb;
    if (ra !== undefined) return -1;
    if (rb !== undefined) return 1;
    return b.count - a.count || a.name.localeCompare(b.name);
  });
}
