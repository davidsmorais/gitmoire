export const formatDay = (secs: number | null): string =>
  secs === null ? '—' : new Date(secs * 1000).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export const repoLabel = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;
