export const formatDay = (secs: number | null): string =>
  secs === null ? '—' : new Date(secs * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export const repoLabel = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

export const dateRangeQuery = (from: string, to: string): { since: number; until: number } | null => {
  const since = Date.parse(`${from}T00:00:00Z`) / 1000;
  const until = Date.parse(`${to}T23:59:59Z`) / 1000;
  return Number.isFinite(since) && Number.isFinite(until) && since <= until ? { since, until } : null;
};
