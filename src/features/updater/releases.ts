export const RELEASES_OWNER = 'dark-magic-studios';
export const RELEASES_REPO = 'gitmoire-releases';
export const UPDATER_FEED_URL = `https://github.com/${RELEASES_OWNER}/${RELEASES_REPO}/releases/latest/download/latest.json`;
export const RELEASES_API_LATEST_URL = `https://api.github.com/repos/${RELEASES_OWNER}/${RELEASES_REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${RELEASES_OWNER}/${RELEASES_REPO}/releases`;
export const SOURCE_REPO_URL = 'https://github.com/davidsmorais/gitmoire';
export const ISSUES_PAGE_URL = `${SOURCE_REPO_URL}/issues`;

export interface LatestReleaseInfo {
  version: string;
  tag: string;
  name: string;
  body: string;
  url: string;
  publishedAt: string | null;
}

function normalizeVersion(input: string): string {
  return input.trim().replace(/^v/i, '');
}

function parseParts(version: string): number[] {
  return normalizeVersion(version)
    .split(/[.+-]/)
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

export function compareVersions(a: string, b: string): number {
  const left = parseParts(a);
  const right = parseParts(b);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i += 1) {
    const l = left[i] ?? 0;
    const r = right[i] ?? 0;
    if (l < r) return -1;
    if (l > r) return 1;
  }
  return 0;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!candidate.trim() || !current.trim()) return false;
  return compareVersions(candidate, current) > 0;
}

export async function fetchLatestReleaseInfo(signal?: AbortSignal): Promise<LatestReleaseInfo | null> {
  const response = await fetch(RELEASES_API_LATEST_URL, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  });
  if (!response.ok) return null;
  const data = (await response.json()) as {
    tag_name?: string;
    name?: string | null;
    body?: string | null;
    html_url?: string;
    published_at?: string | null;
  };
  const tag = typeof data.tag_name === 'string' ? data.tag_name : '';
  if (!tag) return null;
  return {
    version: normalizeVersion(tag),
    tag,
    name: typeof data.name === 'string' && data.name ? data.name : tag,
    body: typeof data.body === 'string' && data.body ? data.body : '',
    url: typeof data.html_url === 'string' && data.html_url ? data.html_url : RELEASES_PAGE_URL,
    publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
  };
}
