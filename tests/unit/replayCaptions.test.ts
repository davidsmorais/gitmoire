import { describe, expect, it } from 'vitest';
import { buildReplayModel, type RepoRecords, type ReplayCommit } from '@darkmagicstudios/core';
import { buildReplayCaptions, captionBudget, scheduleCaptions, type ReplayCaption } from '@/features/replay/captions';

const records = (over: Partial<RepoRecords> = {}): RepoRecords => ({
  topByCommits: { name: 'Ada', email: 'ada@example.com', commits: 120, lines: 4500 },
  topByLines: null,
  contributors: 5,
  newcomers: 2,
  busFactor: 2,
  firstCommit: { oid: 'c0', summary: 'init ada@example.com', author: 'Ada', email: 'ada@example.com', ts: 0 },
  biggestRelease: { tag: 'v2.0', previousTag: 'v1.0', commits: 40, lines: 900, fromTs: 100, toTs: 1500 },
  biggestByLines: { oid: 'c20', summary: 'big', author: 'Bo', email: 'bo@example.com', lines: 12000, files: 30, ts: 1200 },
  biggestByFiles: { oid: 'c30', summary: 'wide', author: 'Bo', email: 'bo@example.com', lines: 800, files: 90, ts: 1800 },
  repoAgeDays: 900,
  busiestDay: { day: '2024-03-05', count: 31 },
  longestStreak: 12,
  longestGapDays: 40,
  busiestMonth: null,
  mostTouchedFile: { path: 'src/secret/file.ts', commits: 77 },
  nightShare: 0.22,
  weekendShare: 0.1,
  netLines: { added: 10, deleted: 5 },
  medianCommitLines: 8,
  soloFiles: 3,
  ...over,
});

const privacy = { hideFiles: false, hideEmails: false };

const model = () => {
  const commits: ReplayCommit[] = Array.from({ length: 60 }, (_, i) => ({
    oid: `c${i}`,
    summary: `commit ${i}`,
    author: 'Test',
    time: i * 60,
    parents: i === 0 ? [] : [`c${i - 1}`],
    refs: [],
  }));
  return buildReplayModel(commits);
};

describe('captionBudget', () => {
  it('scales with video length', () => {
    expect(captionBudget(8)).toBe(4);
    expect(captionBudget(15)).toBe(7);
    expect(captionBudget(30)).toBe(10);
    expect(captionBudget(60)).toBe(12);
  });
});

describe('buildReplayCaptions', () => {
  it('orders by priority and truncates to the budget', () => {
    const captions = buildReplayCaptions(records(), 10, privacy);
    expect(captions.map((c) => c.kind)).toEqual(['top_maintainer', 'first_commit', 'biggest_release', 'biggest_commit']);
    expect(buildReplayCaptions(records(), 60, privacy).length).toBeLessThanOrEqual(12);
  });

  it('skips captions without data', () => {
    const captions = buildReplayCaptions(
      records({ topByCommits: null, firstCommit: null, biggestRelease: null, biggestByLines: null, longestGapDays: null, nightShare: 0, mostTouchedFile: null }),
      60,
      privacy,
    );
    const kinds = captions.map((c) => c.kind);
    expect(kinds).not.toContain('top_maintainer');
    expect(kinds).not.toContain('first_commit');
    expect(kinds).not.toContain('quiet_gap');
    expect(kinds).toContain('repo_age');
  });

  it('sets moment anchors', () => {
    const captions = buildReplayCaptions(records(), 60, privacy);
    expect(captions.find((c) => c.kind === 'biggest_commit')).toMatchObject({ oid: 'c20', ts: 1200 });
    expect(captions.find((c) => c.kind === 'biggest_release')?.ts).toBe(1500);
  });

  it('hides file paths and emails under privacy', () => {
    const captions = buildReplayCaptions(records(), 60, { hideFiles: true, hideEmails: true });
    expect(captions.find((c) => c.kind === 'most_touched_file')?.value).toBe('A single file');
    for (const c of captions) {
      expect(`${c.value} ${c.detail ?? ''}`).not.toContain('@');
    }
  });

  it('keeps the email as an avatar key when masking text', () => {
    const captions = buildReplayCaptions(records(), 60, { hideFiles: false, hideEmails: true });
    expect(captions[0].email).toBe('ada@example.com');
    expect(captions.find((c) => c.kind === 'first_commit')?.detail).toBe('init •••');
  });

  it('keeps file path and email when allowed', () => {
    const captions = buildReplayCaptions(records(), 60, privacy);
    expect(captions.find((c) => c.kind === 'most_touched_file')?.value).toBe('src/secret/file.ts');
    expect(captions[0].email).toBe('ada@example.com');
  });
});

describe('scheduleCaptions', () => {
  const sample = (): ReplayCaption[] => buildReplayCaptions(records(), 60, privacy);

  it('never overlaps and stays within [0, 1]', () => {
    const scheduled = scheduleCaptions(sample(), model());
    expect(scheduled.length).toBeGreaterThan(0);
    scheduled.forEach((c, i) => {
      expect(c.start).toBeGreaterThanOrEqual(0);
      expect(c.end).toBeLessThanOrEqual(1);
      expect(c.end).toBeGreaterThan(c.start);
      if (i > 0) expect(c.start).toBeGreaterThanOrEqual(scheduled[i - 1].end);
    });
  });

  it('centers moment captions on their node', () => {
    const m = model();
    const scheduled = scheduleCaptions(sample(), m);
    const first = scheduled.find((c) => c.kind === 'first_commit');
    const big = scheduled.find((c) => c.kind === 'biggest_commit');
    expect(first?.start).toBe(0);
    const node = m.nodes.find((n) => n.oid === 'c20');
    expect(big).toBeDefined();
    expect(node).toBeDefined();
    expect(((big?.start ?? 0) + (big?.end ?? 0)) / 2).toBeCloseTo(node?.at ?? 0, 5);
  });

  it('is deterministic and handles empty input', () => {
    expect(scheduleCaptions(sample(), model())).toEqual(scheduleCaptions(sample(), model()));
    expect(scheduleCaptions([], model())).toEqual([]);
  });
});
