import { describe, expect, it } from 'vitest';
import { filterSettingHits, SETTING_SEARCH_HITS } from '@/features/settings/settingsSearch';

describe('filterSettingHits', () => {
  it('matches every whitespace-separated term against the index text', () => {
    const hits = filterSettingHits('ssh key');
    expect(hits.some((hit) => hit.id === 'ssh')).toBe(true);
    expect(hits.every((hit) => `${hit.text} ${hit.section}`.toLowerCase().includes('ssh'))).toBe(true);
  });

  it('returns the full index when the query is empty', () => {
    expect(filterSettingHits('')).toHaveLength(filterSettingHits(' ').length);
  });

  it('filters hits to the active settings scope', () => {
    const repoHits = filterSettingHits('', { scope: 'repository' });
    expect(repoHits.length).toBeGreaterThan(0);
    expect(repoHits.every((hit) => hit.scope === 'repository')).toBe(true);
    expect(repoHits.some((hit) => hit.id === 'git-identity')).toBe(true);
    expect(repoHits.some((hit) => hit.id === 'theme')).toBe(false);
  });

  it('still finds repository hits when scoped', () => {
    const hits = filterSettingHits('linear project', { scope: 'repository' });
    expect(hits.some((hit) => hit.id === 'linear')).toBe(true);
  });

  it('indexes every search id exactly once', () => {
    const ids = SETTING_SEARCH_HITS.map((hit) => hit.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
