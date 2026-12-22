import type { ForgeKind, ForgeRemote } from './remote';

export interface LineRange {
  start: number;
  end?: number;
}

const FORGE_LABELS: Record<ForgeKind, string> = {
  github: 'GitHub',
  gitlab: 'GitLab',
  bitbucket: 'Bitbucket',
  'bitbucket-server': 'Bitbucket',
  azure: 'Azure DevOps',
  gitea: 'Gitea',
};

export function forgeLabel(kind: ForgeKind): string {
  return FORGE_LABELS[kind];
}

function encodePath(path: string): string {
  return path
    .replace(/^\/+/, '')
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function bitbucketServerBase(remote: ForgeRemote): string {
  return `${remote.scheme}://${remote.host}/projects/${remote.owner.toUpperCase()}/repos/${remote.repo}`;
}

function normalizeRange(lines?: LineRange | null): { start: number; end: number } | null {
  if (!lines || !Number.isFinite(lines.start) || lines.start < 1) return null;
  const end = lines.end && lines.end > lines.start ? lines.end : lines.start;
  return { start: Math.floor(lines.start), end: Math.floor(end) };
}

export function forgeCommitUrl(remote: ForgeRemote, oid: string): string | null {
  if (!oid) return null;
  switch (remote.kind) {
    case 'github':
      return `${remote.webUrl}/commit/${oid}`;
    case 'gitlab':
      return `${remote.webUrl}/-/commit/${oid}`;
    case 'bitbucket':
      return `${remote.webUrl}/commits/${oid}`;
    case 'bitbucket-server':
      return `${bitbucketServerBase(remote)}/commits/${oid}`;
    case 'azure':
      return `${remote.webUrl}/commit/${oid}`;
    case 'gitea':
      return `${remote.webUrl}/commit/${oid}`;
    default:
      return null;
  }
}

export function forgeFileUrl(
  remote: ForgeRemote,
  rev: string,
  path: string,
  lines?: LineRange | null,
): string | null {
  if (!rev || !path) return null;
  const file = encodePath(path);
  const range = normalizeRange(lines);
  const single = range !== null && range.start === range.end;
  switch (remote.kind) {
    case 'github': {
      const anchor = range ? (single ? `#L${range.start}` : `#L${range.start}-L${range.end}`) : '';
      return `${remote.webUrl}/blob/${rev}/${file}${anchor}`;
    }
    case 'gitlab': {
      const anchor = range ? (single ? `#L${range.start}` : `#L${range.start}-${range.end}`) : '';
      return `${remote.webUrl}/-/blob/${rev}/${file}${anchor}`;
    }
    case 'bitbucket': {
      const anchor = range ? (single ? `#lines-${range.start}` : `#lines-${range.start}:${range.end}`) : '';
      return `${remote.webUrl}/src/${rev}/${file}${anchor}`;
    }
    case 'bitbucket-server': {
      const anchor = range ? (single ? `#${range.start}` : `#${range.start}-${range.end}`) : '';
      return `${bitbucketServerBase(remote)}/browse/${file}?at=${encodeURIComponent(rev)}${anchor}`;
    }
    case 'azure': {
      const params = new URLSearchParams({ path: `/${path.replace(/^\/+/, '')}`, version: `GC${rev}` });
      if (range) {
        params.set('line', String(range.start));
        params.set('lineEnd', String(range.end + 1));
        params.set('lineStartColumn', '1');
        params.set('lineEndColumn', '1');
        params.set('lineStyle', 'plain');
        params.set('_a', 'contents');
      }
      return `${remote.webUrl}?${params.toString()}`;
    }
    case 'gitea': {
      const anchor = range ? (single ? `#L${range.start}` : `#L${range.start}-L${range.end}`) : '';
      return `${remote.webUrl}/src/commit/${rev}/${file}${anchor}`;
    }
    default:
      return null;
  }
}
