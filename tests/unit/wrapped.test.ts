import { describe, expect, it } from 'vitest';
import { demoAgentUsage, demoRepoStats, demoUserStats } from '../../src/core/demoStats';
import { buildWrappedCards, longestStreak, PRIVATE_WRAPPED, wrappedFileBase } from '../../src/features/stats/wrapped';
import { buildStatsQuery, useStats } from '../../src/features/stats/store';
import { dateRangeQuery } from '../../src/features/stats/dates';

const query = { since: null, until: null, excludeMerges: false };
const repo = demoRepoStats(query);
const agents = demoAgentUsage(query);
const input = { repoPath: '/private/secret-repo', repo, user: null, agents, rangeLabel: '2025', privacy: PRIVATE_WRAPPED, logoUrl: 'data:private-logo' };

describe('Repo Wrapped', () => {
  it('builds a repo recap and work highlights from indexed stats', () => {
    const cards = buildWrappedCards(input);
    expect(cards).toHaveLength(2);
    expect(cards[0].tiles.map((tile) => tile.label)).toEqual(['Commits', 'Longest streak', 'Busiest day', 'Busiest hour · author local']);
    expect(cards[0].section?.title).toContain('languages');
    expect(cards[1].tiles[0].label).toContain('Biggest commit');
    expect(cards[1].section?.title).toBe('Most touched files');
  });

  it('defaults to private output, including logo and filename', () => {
    const output = JSON.stringify(buildWrappedCards(input));
    expect(output).not.toContain('secret-repo');
    expect(output).not.toContain(repo.hotspots[0].path);
    expect(output).not.toContain('data:private-logo');
    expect(output).not.toContain(repo.contributors[0].email);
    expect(wrappedFileBase(input.repoPath, PRIVATE_WRAPPED)).toBe('gitmoire-wrapped');
  });

  it('reveals details only when explicitly allowed and redacts email-like details', () => {
    const privacy = { hideRepos: false, hideFiles: false, hideEmails: true };
    const cards = buildWrappedCards({ ...input, repoPath: '/private/owner@example.com', repo: { ...repo, hotspots: [{ ...repo.hotspots[0], path: 'owner@example.com' }] }, privacy });
    expect(JSON.stringify(cards)).not.toContain('owner@example.com');
    expect(cards[1].section?.rows[0].label).toBe('[email hidden]');
    expect(wrappedFileBase('/private/owner@example.com', privacy)).not.toContain('owner@example.com');
    const visible = buildWrappedCards({ ...input, privacy: { ...privacy, hideEmails: false } });
    expect(visible[0].title).toContain('secret-repo');
    expect(visible[1].section?.rows[0].label).toBe(repo.hotspots[0].path);
  });

  it('renders personal cross-repo cards with identity-filtered highlights', () => {
    const cards = buildWrappedCards({ ...input, repoPath: null, repo: null, user: demoUserStats(query) });
    expect(cards[0].subtitle).toContain('Personal Wrapped');
    expect(cards[0].tiles[1].value).toBe(`${demoUserStats(query).longestStreak} days`);
    expect(cards[1].section?.rows.length).toBeGreaterThan(0);
    expect(cards[1].subtitle).toBe('Where the work happened');
    expect(cards[1].section?.rows.length).toBeGreaterThan(0);
    expect(cards.at(-1)?.tiles[0].value).toBe('4');
    expect(cards.at(-1)?.section?.title).toContain('not attribution');
  });

  it('shows repository logos on global cards only when repo names are visible', () => {
    const user = demoUserStats(query);
    const logos = { [user.topRepos[0].repo]: 'data:repo-logo' };
    const visible = buildWrappedCards({ ...input, repoPath: null, repo: null, user, logos, privacy: { hideRepos: false, hideFiles: true, hideEmails: true } });
    expect(visible[1].section?.rows[0].logoUrl).toBe('data:repo-logo');
    expect(visible[0].logos).toEqual(['data:repo-logo']);
    const hidden = buildWrappedCards({ ...input, repoPath: null, repo: null, user, logos });
    expect(JSON.stringify(hidden)).not.toContain('data:repo-logo');
  });

  it('scopes agent runs to the selected repository and does not call them manual commits', () => {
    const cards = buildWrappedCards({ ...input, repoPath: '/demo/gitmoire' });
    expect(cards[2].tiles[0].value).toBe('2');
    expect(JSON.stringify(cards)).not.toContain('manual');
  });

  it('makes a useful quiet card and a sensible one-commit recap', () => {
    const empty = { ...repo, activity: { ...repo.activity, total: 0, days: [], hours: [] }, hotspots: [], biggestCommit: null, topLanguages: [] };
    const cards = buildWrappedCards({ ...input, repo: empty });
    expect(cards).toHaveLength(1);
    expect(cards[0].section?.title).toBe('A quiet chapter');
    const single = buildWrappedCards({ ...input, repo: { ...empty, activity: { ...empty.activity, total: 1, days: [{ day: '2025-01-01', count: 1 }] } } });
    expect(single).toHaveLength(1);
    expect(single[0].tiles).toContainEqual({ label: 'Longest streak', value: '1 day' });
    expect(single[0].tiles.some((tile) => tile.label.includes('hour'))).toBe(false);
  });

  it('counts consecutive active calendar days across leap days and duplicate entries', () => {
    expect(longestStreak([{ day: '2024-03-01', count: 1 }, { day: '2024-02-28', count: 1 }, { day: '2024-02-29', count: 2 }, { day: '2024-02-29', count: 2 }, { day: '2024-03-02', count: 0 }])).toBe(3);
    expect(longestStreak([])).toBe(0);
  });

  it('applies inclusive UTC custom dates and clears stale cards when the range changes', () => {
    const range = dateRangeQuery('2024-01-01', '2024-12-31');
    expect(range).toEqual({ since: 1704067200, until: 1735689599 });
    expect(dateRangeQuery('2024-12-31', '2024-01-01')).toBeNull();
    expect(dateRangeQuery('', '')).toBeNull();
    expect(buildStatsQuery('all', true, 0, range)).toEqual({ ...range, excludeMerges: true });
    useStats.setState({ repo });
    useStats.getState().setDateRange(range);
    expect(useStats.getState().repo).toBeNull();
    useStats.getState().setPreset('all');
    expect(useStats.getState().dateRange).toBeNull();
  });
});
