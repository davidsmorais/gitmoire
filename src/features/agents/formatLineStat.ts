/** Compact count: 999 → "999", 1234 → "1.2k", 12500 → "13k", 1_200_000 → "1.2M". */
export const formatCount = (n: number): string => {
  const v = Math.max(0, Math.round(n));
  if (v < 1000) return String(v);
  if (v < 10_000) return `${(Math.floor(v / 100) / 10).toString()}k`;
  if (v < 1_000_000) return `${Math.round(v / 1000)}k`;
  return `${(Math.floor(v / 100_000) / 10).toString()}M`;
};

export const hasLineStat = (additions: number, deletions: number): boolean =>
  additions > 0 || deletions > 0;
