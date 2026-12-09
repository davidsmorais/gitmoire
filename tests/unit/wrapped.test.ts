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
    expect(cards).toHaveLength(3);
    expect(cards[0].tiles.map((tile) => tile.label)).toEqual(['Commits', 'Longest streak', 'Busiest day', 'Busiest hour · author local']);
    expect(cards[0].section?.title).toContain('languages');
    expect(cards[1].tiles[0].label).toContain('Biggest commit');
    expect(cards[1].section?.title).toBe('Biggest commits');
    expect(cards[2].section?.title).toBe('Most touched files');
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
    expect(cards[2].section?.rows[0].label).toBe('[email hidden]');
    expect(wrappedFileBase('/private/owner@example.com', privacy)).not.toContain('owner@example.com');
    const visible = buildWrappedCards({ ...input, privacy: { ...privacy, hideEmails: false } });
    expect(visible[0].title).toContain('secret-repo');
    expect(visible[2].section?.rows[0].label).toBe(repo.hotspots[0].path);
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
    expect(cards.at(-1)?.tiles[0].value).toBe('2');
    expect(JSON.stringify(cards)).not.toContain('manual');
  });

  it('makes a useful quiet card and a sensible one-commit recap', () => {
    const empty = { ...repo, activity: { ...repo.activity, total: 0, days: [], hours: [] }, hotspots: [], biggestCommit: null, biggestCommits: undefined, topLanguages: [] };
    const cards = buildWrappedCards({ ...input, repo: empty });
    expect(cards).toHaveLength(1);
    expect(cards[0].section?.title).toBe('A quiet chapter');
    const single = buildWrappedCards({ ...input, repo: { ...empty, activity: { ...empty.activity, total: 1, days: [{ day: '2025-01-01', count: 1 }] } } });
    expect(single).toHaveLength(1);
    expect(single[0].tiles).toContainEqual({ label: 'Longest streak', value: '1 day' });
    expect(single[0].tiles.some((tile) => tile.label.includes('hour'))).toBe(false);
  });

  it('adds team, craft, rhythm and release content from records', () => {
    const big = (oid: string, lines: number, files: number) => ({ oid, summary: `change ${oid}`, author: 'Ada', email: 'ada@example.com', lines, files, ts: 1700000000 });
    const records = {
      topByCommits: { name: 'Ada', email: 'ada@example.com', commits: 50, lines: 900 },
      topByLines: { name: 'Bob', email: 'bob@example.com', commits: 10, lines: 5000 },
      contributors: 3, newcomers: 1, busFactor: 2, firstCommit: null,
      biggestRelease: { tag: 'v2.0.0', previousTag: 'v1.0.0', commits: 42, lines: 100, fromTs: 1, toTs: 2 },
      biggestByLines: big('aaaaaaaa1', 900, 3), biggestByFiles: big('bbbbbbbb2', 100, 40),
      repoAgeDays: 100, busiestDay: null, longestStreak: 3, longestGapDays: null,
      busiestMonth: { month: '2025-03', count: 20 }, mostTouchedFile: null,
      nightShare: 0.12, weekendShare: 0.25, netLines: { added: 3000, deleted: 1000 }, medianCommitLines: 14, soloFiles: 7,
    };
    const richRepo = {
      ...repo,
      contributors: [
        { name: 'Ada', email: 'Ada@Example.com', commits: 30, additions: 100, deletions: 50, first: 1, last: 2 },
        { name: 'Ada', email: 'ada@example.com', commits: 20, additions: 10, deletions: 5, first: 1, last: 2 },
        { name: 'Bob', email: 'bob@example.com', commits: 10, additions: 400, deletions: 100, first: 1, last: 2 },
      ],
      biggestCommits: { byLines: [big('aaaaaaaa1', 900, 3), big('cccccccc3', 800, 2)], byFiles: [big('bbbbbbbb2', 100, 40), big('aaaaaaaa1', 900, 3)] },
    };
    const avatar = {} as CanvasImageSource;
    const privacy = { hideRepos: false, hideFiles: false, hideEmails: false, hideIdentity: false };
    const identity = { name: 'Ada', email: 'ada@example.com', avatar: null };
    const cards = buildWrappedCards({ ...input, repoPath: '/demo/gitmoire', repo: richRepo, records, privacy, identity, avatars: { 'ada@example.com': avatar } });
    expect(cards.map((card) => card.subtitle)).toEqual(['Repo Wrapped', 'The people behind it', 'The work that moved things forward', 'Where the work kept returning', 'Your tools, your craft']);
    expect(cards.every((card) => card.tiles.length <= 4)).toBe(true);
    expect(cards[3].tiles.map((tile) => tile.label)).toEqual(['Busiest month', 'Weekend · night share', 'Median commit size', 'Solo files']);
    expect(cards[3].tiles[1].value).toMatch(/^25% · /);
    const team = cards[1];
    expect(team.section?.rows.map((row) => row.label)).toEqual(['Ada', 'Bob']);
    expect(team.section?.rows[0]).toMatchObject({ value: 50, email: 'Ada@Example.com', avatar });
    expect(team.tiles.map((tile) => tile.value)).toEqual(['Ada', 'Bob', '2', '3 · 1']);
    const craft = cards[2];
    expect(craft.section?.rows.map((row) => row.label)).toEqual(['change aaaaaaaa1', 'change cccccccc3', 'change bbbbbbbb2']);
    expect(craft.section?.rows[0].text).toBe('900 lines · 3 files');
    expect(craft.tiles).toContainEqual({ label: 'Biggest release', value: 'v2.0.0 · 42 commits' });
    expect(craft.tiles.find((tile) => tile.label === 'Net lines')?.value).toMatch(/^\+3.* \/ −1/);
    expect(cards.every((card) => card.identity?.name === 'Ada')).toBe(true);
    expect(cards[3].section?.title).toBe('Most touched files');
  });

  it('hides identity, emails and commit summaries according to privacy', () => {
    const big = { oid: 'deadbeefcafe', summary: 'fix secret-file.ts', author: 'A', email: 'a@x.io', lines: 10, files: 1, ts: 1 };
    const records = { topByCommits: null, topByLines: null, contributors: 2, newcomers: 0, busFactor: 1, firstCommit: null, biggestRelease: null, biggestByLines: big, biggestByFiles: big, repoAgeDays: null, busiestDay: null, longestStreak: 0, longestGapDays: null, busiestMonth: null, mostTouchedFile: null, nightShare: 0, weekendShare: 0, netLines: { added: 0, deleted: 0 }, medianCommitLines: 0, soloFiles: 0 };
    const richRepo = { ...repo, contributors: [{ name: 'Zed <zed@x.io>', email: 'zed@x.io', commits: 2, additions: 1, deletions: 1, first: 1, last: 2 }], biggestCommits: { byLines: [big], byFiles: [big] } };
    const identity = { name: 'Zed', email: 'zed@x.io', avatar: null };
    const hidden = buildWrappedCards({ ...input, repo: richRepo, records, identity });
    expect(hidden.some((card) => card.identity)).toBe(false);
    const output = JSON.stringify(hidden);
    expect(output).not.toContain('secret-file');
    expect(output).not.toContain('zed@x.io');
    expect(output).toContain('Commit deadbee');
    expect(hidden.find((card) => card.subtitle === 'The work that moved things forward')?.section?.rows).toHaveLength(1);
    const masked = buildWrappedCards({ ...input, repo: richRepo, records, identity, privacy: { hideRepos: true, hideFiles: false, hideEmails: true, hideIdentity: false } });
    expect(masked[0].identity).toEqual({ name: 'Zed', email: null, avatar: null });
    expect(JSON.stringify(masked)).not.toContain('zed@x.io');
  });

  it('only shows the team card for more than one contributor', () => {
    const solo = { topByCommits: null, topByLines: null, contributors: 1, newcomers: 0, busFactor: 1, firstCommit: null, biggestRelease: null, biggestByLines: null, biggestByFiles: null, repoAgeDays: null, busiestDay: null, longestStreak: 0, longestGapDays: null, busiestMonth: null, mostTouchedFile: null, nightShare: 0, weekendShare: 0, netLines: { added: 0, deleted: 0 }, medianCommitLines: 0, soloFiles: 0 };
    expect(buildWrappedCards({ ...input, records: solo }).some((card) => card.subtitle === 'The people behind it')).toBe(false);
    expect(buildWrappedCards({ ...input, records: { ...solo, contributors: 2 } }).some((card) => card.subtitle === 'The people behind it')).toBe(true);
    expect(buildWrappedCards({ ...input, repoPath: null, repo: null, user: demoUserStats(query), records: { ...solo, contributors: 2 } }).some((card) => card.subtitle === 'The people behind it')).toBe(false);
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
