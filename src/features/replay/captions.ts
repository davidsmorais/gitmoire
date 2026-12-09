import { formatCompact, type RepoRecords, type ReplayModel } from '@darkmagicstudios/core';

export type ReplayCaptionKind =
  | 'top_maintainer'
  | 'first_commit'
  | 'biggest_release'
  | 'biggest_commit'
  | 'repo_age'
  | 'busiest_day'
  | 'longest_streak'
  | 'quiet_gap'
  | 'most_touched_file'
  | 'contributors'
  | 'night_owl'
  | 'newcomers';

export interface ReplayCaption {
  kind: ReplayCaptionKind;
  eyebrow: string;
  value: string;
  detail: string | null;
  email: string | null;
  oid: string | null;
  ts: number | null;
}

export interface ScheduledCaption extends ReplayCaption {
  start: number;
  end: number;
}

export interface CaptionPrivacy {
  hideFiles: boolean;
  hideEmails: boolean;
}

export const captionBudget = (seconds: number): number => (seconds <= 10 ? 4 : seconds <= 20 ? 7 : seconds <= 30 ? 10 : 12);

const EMAIL_PATTERN = /[^\s<>()]+@[^\s<>()]+/g;
const DAY_FORMAT = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
const MIN_GAP = 0.012;

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const formatAge = (days: number): string => {
  if (days < 60) return plural(days, 'day');
  if (days < 730) return plural(Math.round(days / 30.4), 'month');
  const years = days / 365.25;
  return `${years >= 10 ? Math.round(years) : years.toFixed(1).replace(/\.0$/, '')} years`;
};

const formatDay = (day: string): string => {
  const ms = Date.parse(`${day}T00:00:00Z`);
  return Number.isNaN(ms) ? day : DAY_FORMAT.format(ms);
};

const base = (kind: ReplayCaptionKind, eyebrow: string, value: string, detail: string | null = null): ReplayCaption => ({
  kind,
  eyebrow,
  value,
  detail,
  email: null,
  oid: null,
  ts: null,
});

export const buildReplayCaptions = (records: RepoRecords, seconds: number, privacy: CaptionPrivacy): ReplayCaption[] => {
  const out: ReplayCaption[] = [];
  const {
    topByCommits,
    firstCommit,
    biggestRelease,
    biggestByLines,
    biggestByFiles,
    repoAgeDays,
    busiestDay,
    longestStreak,
    longestGapDays,
    mostTouchedFile,
    contributors,
    newcomers,
    nightShare,
  } = records;

  if (topByCommits) {
    out.push({
      ...base(
        'top_maintainer',
        contributors <= 1 ? 'SOLO MAINTAINER' : 'TOP MAINTAINER',
        topByCommits.name,
        `${plural(topByCommits.commits, 'commit')} · ${plural(topByCommits.lines, 'line')}`,
      ),
      email: topByCommits.email,
    });
  }
  if (firstCommit) {
    out.push({
      ...base('first_commit', 'FIRST COMMIT', firstCommit.author, firstCommit.summary),
      email: firstCommit.email,
      oid: firstCommit.oid,
      ts: firstCommit.ts,
    });
  }
  if (biggestRelease) {
    out.push({
      ...base(
        'biggest_release',
        'BIGGEST RELEASE',
        biggestRelease.tag,
        biggestRelease.previousTag
          ? `${plural(biggestRelease.commits, 'commit')} since ${biggestRelease.previousTag}`
          : plural(biggestRelease.commits, 'commit'),
      ),
      ts: biggestRelease.toTs,
    });
  }
  if (biggestByLines) {
    const sameCommit = biggestByFiles && biggestByFiles.oid === biggestByLines.oid;
    const parts = [`${plural(biggestByLines.files, 'file')} touched`];
    if (biggestByFiles && !sameCommit) parts.push(`widest: ${plural(biggestByFiles.files, 'file')}`);
    out.push({
      ...base('biggest_commit', 'BIGGEST COMMIT', `${formatCompact(biggestByLines.lines)} lines`, parts.join(' · ')),
      email: biggestByLines.email,
      oid: biggestByLines.oid,
      ts: biggestByLines.ts,
    });
  }
  if (repoAgeDays !== null && repoAgeDays > 0) {
    out.push(base('repo_age', 'REPO AGE', formatAge(repoAgeDays), 'since the first commit'));
  }
  if (busiestDay) {
    out.push(base('busiest_day', 'BUSIEST DAY', plural(busiestDay.count, 'commit'), formatDay(busiestDay.day)));
  }
  if (longestStreak > 1) {
    out.push(base('longest_streak', 'LONGEST STREAK', plural(longestStreak, 'day'), 'of commits in a row'));
  }
  if (longestGapDays !== null && longestGapDays > 1) {
    out.push(base('quiet_gap', 'QUIETEST STRETCH', plural(longestGapDays, 'day'), 'without a single commit'));
  }
  if (mostTouchedFile) {
    out.push(
      base(
        'most_touched_file',
        'MOST TOUCHED FILE',
        privacy.hideFiles ? 'A single file' : mostTouchedFile.path,
        `${plural(mostTouchedFile.commits, 'commit')} changed it`,
      ),
    );
  }
  if (contributors > 1) {
    out.push(
      base('contributors', 'CONTRIBUTORS', formatCompact(contributors), newcomers > 0 ? `${plural(newcomers, 'newcomer')} among them` : 'people shaped this repo'),
    );
  } else if (newcomers > 0) {
    out.push(base('newcomers', 'NEWCOMERS', formatCompact(newcomers), 'new faces joined'));
  }
  if (nightShare > 0) {
    out.push(base('night_owl', 'NIGHT OWL', `${Math.round(nightShare * 100)}%`, 'of commits after dark'));
  }

  const mask = (text: string) => text.replace(EMAIL_PATTERN, '•••');
  return out
    .slice(0, captionBudget(seconds))
    .map((caption) =>
      privacy.hideEmails
        ? { ...caption, value: mask(caption.value), detail: caption.detail === null ? null : mask(caption.detail) }
        : caption,
    );
};

export const findCaptionNode = (model: ReplayModel, caption: Pick<ReplayCaption, 'oid' | 'ts'>): number => {
  const { nodes } = model;
  if (nodes.length === 0) return -1;
  if (caption.oid) {
    const exact = nodes.findIndex((node) => node.oid === caption.oid);
    if (exact >= 0) return exact;
  }
  if (caption.ts === null) return -1;
  let best = 0;
  let bestDelta = Number.POSITIVE_INFINITY;
  nodes.forEach((node, i) => {
    const delta = Math.abs(node.time - (caption.ts as number));
    if (delta < bestDelta) {
      bestDelta = delta;
      best = i;
    }
  });
  return best;
};

interface Slot {
  start: number;
  end: number;
}

export const scheduleCaptions = (captions: readonly ReplayCaption[], model: ReplayModel): ScheduledCaption[] => {
  const count = captions.length;
  if (count === 0) return [];
  const width = Math.max(0.02, (1 - MIN_GAP * (count + 1)) / count);
  const placed = new Map<number, Slot>();
  const taken: Slot[] = [];

  const collides = (slot: Slot) => taken.some((t) => slot.start < t.end + MIN_GAP && slot.end + MIN_GAP > t.start);

  const moments = captions
    .map((caption, index) => {
      const nodeIndex = findCaptionNode(model, caption);
      return { index, at: nodeIndex >= 0 ? model.nodes[nodeIndex].at : null };
    })
    .filter((m): m is { index: number; at: number } => m.at !== null);
  moments.sort((a, b) => a.at - b.at || a.index - b.index);

  for (const moment of moments) {
    const start = Math.min(1 - width, Math.max(0, moment.at - width / 2));
    const slot = { start, end: start + width };
    if (collides(slot)) continue;
    placed.set(moment.index, slot);
    taken.push(slot);
  }

  const gaps = (): Slot[] => {
    const sorted = [...taken].sort((a, b) => a.start - b.start);
    const free: Slot[] = [];
    let cursor = 0;
    for (const t of sorted) {
      if (t.start - cursor > 0) free.push({ start: cursor, end: t.start });
      cursor = Math.max(cursor, t.end);
    }
    if (cursor < 1) free.push({ start: cursor, end: 1 });
    return free;
  };

  captions.forEach((_, index) => {
    if (placed.has(index)) return;
    const free = gaps();
    const slot = free.find((g) => g.end - g.start >= width + MIN_GAP * 2);
    if (slot) {
      const left = slot.start + (slot.start === 0 ? 0 : MIN_GAP);
      const next = { start: left, end: left + width };
      placed.set(index, next);
      taken.push(next);
      return;
    }
    const best = free.reduce<Slot | null>((acc, g) => (acc === null || g.end - g.start > acc.end - acc.start ? g : acc), null);
    if (best && best.end - best.start - MIN_GAP * 2 >= width * 0.6) {
      const next = { start: best.start + MIN_GAP, end: best.end - MIN_GAP };
      placed.set(index, next);
      taken.push(next);
    }
  });

  return captions
    .map((caption, index) => {
      const slot = placed.get(index);
      return slot ? { ...caption, start: slot.start, end: slot.end } : null;
    })
    .filter((c): c is ScheduledCaption => c !== null)
    .sort((a, b) => a.start - b.start);
};
