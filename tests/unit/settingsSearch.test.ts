import { describe, expect, it } from 'vitest';
import { filterSettingHits } from '@/features/settings/settingsSearch';

describe('filterSettingHits', () => {
  it('matches every whitespace-separated term against the index text', () => {
    const hits = filterSettingHits('ssh key');
    expect(hits.some((hit) => hit.id === 'ssh')).toBe(true);
    expect(hits.every((hit) => `${hit.text} ${hit.section}`.toLowerCase().includes('ssh'))).toBe(true);
  });

  it('returns the full index when the query is empty', () => {
    expect(filterSettingHits('')).toHaveLength(filterSettingHits(' ').length);
  });
});
