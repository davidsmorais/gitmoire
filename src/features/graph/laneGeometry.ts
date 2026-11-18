export const ROW_HEIGHT = 32;
export const LANE_WIDTH = 20;
export const LANE_WIDTH_MIN = 11;
export const GUTTER_MAX_WIDTH = 190;
export const GUTTER_BASE = 18;
export const GRAPH_WIDTH_MIN = 48;
export const GRAPH_WIDTH_MAX = 640;
export const AVATAR_SIZE = 20;
export const NODE_RING = 2;
export const NODE_HALO = 1.5;
export const CORNER_RADIUS = 6;
export const PAN_STEP = 1;

export const nodeInset = AVATAR_SIZE / 2 + NODE_RING + NODE_HALO + 1;

export const laneX = (lane: number, laneWidth: number = LANE_WIDTH) => nodeInset + lane * laneWidth;

export function laneWidthFor(maxLane: number): number {
  const fit = Math.floor((GUTTER_MAX_WIDTH - GUTTER_BASE) / (maxLane + 1));
  return Math.max(LANE_WIDTH_MIN, Math.min(LANE_WIDTH, fit));
}

export function gutterWidthFor(maxLane: number, laneWidth: number): number {
  return GUTTER_BASE + (maxLane + 1) * laneWidth;
}

export const contentWidthFor = (maxLane: number): number => gutterWidthFor(maxLane, LANE_WIDTH);

export const clampGraphWidth = (width: number): number =>
  Math.round(Math.min(GRAPH_WIDTH_MAX, Math.max(GRAPH_WIDTH_MIN, width)));

export const REFS_WIDTH_MIN = 88;
export const REFS_WIDTH_MAX = 400;
export const AUTHOR_WIDTH_MIN = 72;
export const AUTHOR_WIDTH_MAX = 320;

export const clampRefsWidth = (width: number): number =>
  Math.round(Math.min(REFS_WIDTH_MAX, Math.max(REFS_WIDTH_MIN, width)));

export const clampAuthorWidth = (width: number): number =>
  Math.round(Math.min(AUTHOR_WIDTH_MAX, Math.max(AUTHOR_WIDTH_MIN, width)));

export function visibleGutterWidth(stored: number | null, maxLane: number): number {
  if (stored !== null) return clampGraphWidth(stored);
  return Math.min(contentWidthFor(maxLane), GUTTER_MAX_WIDTH);
}

export const panLimit = (contentWidth: number, visibleWidth: number): number =>
  Math.max(0, contentWidth - visibleWidth);

export const clampPan = (pan: number, contentWidth: number, visibleWidth: number): number =>
  Math.min(panLimit(contentWidth, visibleWidth), Math.max(0, pan));

export function pinnedNodeBounds(visibleWidth: number): { min: number; max: number } {
  const min = 1;
  const max = Math.max(min, visibleWidth - AVATAR_SIZE - 1);
  return { min, max };
}

export function pinnedAvatarLeft(nodeX: number, pan: number, visibleWidth: number): number {
  const { min, max } = pinnedNodeBounds(visibleWidth);
  return Math.min(max, Math.max(min, nodeX - pan - AVATAR_SIZE / 2));
}

const radiusFor = (distance: number, vertical: number): number =>
  Math.max(0, Math.min(CORNER_RADIUS, Math.abs(distance), vertical));

export function closingRailPath(fromX: number, toX: number, cy: number): string {
  if (fromX === toX) return `M ${fromX} 0 V ${cy}`;
  const dir = toX > fromX ? 1 : -1;
  const r = radiusFor(toX - fromX, cy);
  return `M ${fromX} 0 V ${cy - r} Q ${fromX} ${cy} ${fromX + dir * r} ${cy} H ${toX}`;
}

export function mergeRailPath(fromX: number, toX: number, cy: number, height: number): string {
  if (fromX === toX) return `M ${fromX} ${cy} V ${height}`;
  const dir = toX > fromX ? 1 : -1;
  const r = radiusFor(toX - fromX, height - cy);
  return `M ${fromX} ${cy} H ${toX - dir * r} Q ${toX} ${cy} ${toX} ${cy + r} V ${height}`;
}

export function nextPan(
  current: number,
  delta: number,
  contentWidth: number,
  visibleWidth: number,
): number {
  return clampPan(current + delta * PAN_STEP, contentWidth, visibleWidth);
}
