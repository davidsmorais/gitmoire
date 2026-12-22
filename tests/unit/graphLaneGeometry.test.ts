import { describe, expect, it } from 'vitest';
import {
  AVATAR_SIZE,
  GRAPH_WIDTH_MAX,
  GRAPH_WIDTH_MIN,
  GUTTER_MAX_WIDTH,
  LANE_WIDTH,
  clampGraphWidth,
  clampPan,
  closingRailPath,
  contentWidthFor,
  mergeRailPath,
  nextPan,
  panLimit,
  pinnedAvatarLeft,
  visibleGutterWidth,
} from '@/features/graph/laneGeometry';
import { matchFilterOf } from '@/features/graph/store';
import { displayRef } from '@/features/compare/CompareDialog';

describe('lane rails', () => {
  it('draws a closing rail as a vertical run then an orthogonal corner into the node row', () => {
    expect(closingRailPath(60, 20, 16)).toBe('M 60 0 V 10 Q 60 16 54 16 H 20');
    expect(closingRailPath(20, 60, 16)).toBe('M 20 0 V 10 Q 20 16 26 16 H 60');
  });

  it('keeps a straight vertical when the rail is already on the node lane', () => {
    expect(closingRailPath(20, 20, 16)).toBe('M 20 0 V 16');
    expect(mergeRailPath(20, 20, 16, 32)).toBe('M 20 16 V 32');
  });

  it('draws a merge rail as a horizontal run then a corner down to the next row', () => {
    expect(mergeRailPath(20, 60, 16, 32)).toBe('M 20 16 H 54 Q 60 16 60 22 V 32');
    expect(mergeRailPath(60, 20, 16, 32)).toBe('M 60 16 H 26 Q 20 16 20 22 V 32');
  });

  it('shrinks the corner radius on narrow lane gaps', () => {
    expect(closingRailPath(20, 24, 16)).toBe('M 20 0 V 12 Q 20 16 24 16 H 24');
  });
});

describe('graph column width', () => {
  it('keeps lane spacing fixed and grows the content width with the lane count', () => {
    expect(contentWidthFor(1) - contentWidthFor(0)).toBe(LANE_WIDTH);
    expect(contentWidthFor(9) - contentWidthFor(8)).toBe(LANE_WIDTH);
  });

  it('auto width caps at the gutter max and a stored width wins', () => {
    expect(visibleGutterWidth(null, 0)).toBe(contentWidthFor(0));
    expect(visibleGutterWidth(null, 30)).toBe(GUTTER_MAX_WIDTH);
    expect(visibleGutterWidth(300, 0)).toBe(300);
  });

  it('clamps stored widths to the allowed range', () => {
    expect(clampGraphWidth(1)).toBe(GRAPH_WIDTH_MIN);
    expect(clampGraphWidth(99999)).toBe(GRAPH_WIDTH_MAX);
    expect(clampGraphWidth(120.6)).toBe(121);
  });
});

describe('graph horizontal pan', () => {
  it('only pans when the lanes overflow the column', () => {
    expect(panLimit(150, 190)).toBe(0);
    expect(panLimit(400, 190)).toBe(210);
  });

  it('clamps the offset between zero and the overflow', () => {
    expect(clampPan(-20, 400, 190)).toBe(0);
    expect(clampPan(500, 400, 190)).toBe(210);
    expect(clampPan(50, 150, 190)).toBe(0);
  });

  it('accumulates wheel deltas inside the limit', () => {
    expect(nextPan(0, 40, 400, 190)).toBe(40);
    expect(nextPan(200, 40, 400, 190)).toBe(210);
    expect(nextPan(10, -40, 400, 190)).toBe(0);
  });

  it('pins an avatar at the column edge once its node scrolls out of view', () => {
    expect(pinnedAvatarLeft(300, 0, 190)).toBe(190 - AVATAR_SIZE - 1);
    expect(pinnedAvatarLeft(30, 200, 190)).toBe(1);
    expect(pinnedAvatarLeft(100, 20, 190)).toBe(100 - 20 - AVATAR_SIZE / 2);
  });
});

describe('graph match filter', () => {
  const find = {
    text: 'fix',
    author: 'ana',
    path: '',
    content: '',
    contentRegex: false,
    since: '',
    until: '',
  };

  it('narrows the history only when the filter is on and a query exists', () => {
    expect(matchFilterOf({ branch: '', matchesOnly: true }, find)).toEqual({ search: 'fix', author: 'ana' });
    expect(matchFilterOf({ branch: '', matchesOnly: false }, find)).toEqual({});
    expect(matchFilterOf({ branch: '', matchesOnly: true }, null)).toEqual({});
  });

  it('drops empty halves of the query', () => {
    expect(
      matchFilterOf({ branch: '', matchesOnly: true }, { ...find, author: '' }),
    ).toEqual({
      search: 'fix',
      author: undefined,
    });
  });
});

describe('compare ref labels', () => {
  it('shortens commit ids and leaves branch names alone', () => {
    expect(displayRef('0123456789abcdef0123456789abcdef01234567')).toBe('0123456');
    expect(displayRef('feature/x')).toBe('feature/x');
  });
});
