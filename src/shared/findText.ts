export interface TextMatch {
  start: number;
  end: number;
}

export function findTextMatches(
  text: string,
  query: string,
  caseSensitive: boolean,
): TextMatch[] {
  if (!query) return [];
  const hay = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const matches: TextMatch[] = [];
  let index = hay.indexOf(needle);
  while (index !== -1) {
    matches.push({ start: index, end: index + needle.length });
    index = hay.indexOf(needle, index + Math.max(needle.length, 1));
  }
  return matches;
}
