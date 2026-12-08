/**
 * A tiny pixel canvas used by the 8-bit renderers.
 *
 * Parts are drawn in the same 64×64 coordinate space as the vector parts (so they share
 * `BODY_ANCHORS`), then snapped to a 32×32 grid where every cell is one "pixel".
 * Shapes are sampled at each cell's centre and get a one-pixel outline in the part's
 * dark shade; small details are hand-placed sprites.
 */

/** Cells per side. Each cell covers 2×2 units of the 64×64 vector space. */
export const PIXEL_GRID = 32;

const UNIT = 64 / PIXEL_GRID;

/** Point test in 64×64 units. */
export type PixelMask = (x: number, y: number) => boolean;

/** Sprite rows: `M` main, `D` dark, `L` light, anything else is transparent. */
export type PixelSprite = readonly string[];

export interface PixelInk {
  main: string;
  dark: string;
  light: string;
}

/** Converts a 64×64 coordinate to its grid cell. */
export const toCell = (value: number) => Math.floor(value / UNIT);

export const ellipseMask =
  (cx: number, cy: number, rx: number, ry: number): PixelMask =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

export const polygonMask =
  (points: readonly (readonly [number, number])[]): PixelMask =>
  (x, y) => {
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };

export const unionMask =
  (...masks: PixelMask[]): PixelMask =>
  (x, y) =>
    masks.some((mask) => mask(x, y));

export class PixelCanvas {
  private readonly cells: (string | null)[] = new Array(PIXEL_GRID * PIXEL_GRID).fill(null);

  get(cx: number, cy: number): string | null {
    if (cx < 0 || cy < 0 || cx >= PIXEL_GRID || cy >= PIXEL_GRID) return null;
    return this.cells[cy * PIXEL_GRID + cx];
  }

  /** Paints one cell (grid coordinates). Out-of-range cells are ignored. */
  plot(cx: number, cy: number, color: string): void {
    if (cx < 0 || cy < 0 || cx >= PIXEL_GRID || cy >= PIXEL_GRID) return;
    this.cells[cy * PIXEL_GRID + cx] = color;
  }

  /**
   * Fills every cell whose centre falls inside `mask` with `ink.main`, and the cells on the
   * shape's edge with `ink.dark`. Pass `outline: false` for a flat fill.
   */
  shape(mask: PixelMask, ink: Pick<PixelInk, 'main' | 'dark'>, outline = true): void {
    const inside = new Set<number>();
    for (let cy = 0; cy < PIXEL_GRID; cy += 1) {
      for (let cx = 0; cx < PIXEL_GRID; cx += 1) {
        if (mask(cx * UNIT + UNIT / 2, cy * UNIT + UNIT / 2)) inside.add(cy * PIXEL_GRID + cx);
      }
    }
    const has = (cx: number, cy: number) =>
      cx >= 0 && cy >= 0 && cx < PIXEL_GRID && cy < PIXEL_GRID && inside.has(cy * PIXEL_GRID + cx);
    for (const index of inside) {
      const cx = index % PIXEL_GRID;
      const cy = Math.floor(index / PIXEL_GRID);
      const edge = !has(cx - 1, cy) || !has(cx + 1, cy) || !has(cx, cy - 1) || !has(cx, cy + 1);
      this.plot(cx, cy, outline && edge ? ink.dark : ink.main);
    }
  }

  /** One-pixel line between two 64×64 points (Bresenham). */
  line(x0: number, y0: number, x1: number, y1: number, color: string): void {
    let cx = toCell(x0);
    let cy = toCell(y0);
    const ex = toCell(x1);
    const ey = toCell(y1);
    const dx = Math.abs(ex - cx);
    const dy = -Math.abs(ey - cy);
    const sx = cx < ex ? 1 : -1;
    const sy = cy < ey ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.plot(cx, cy, color);
      if (cx === ex && cy === ey) return;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        cx += sx;
      }
      if (e2 <= dx) {
        err += dx;
        cy += sy;
      }
    }
  }

  /**
   * Stamps a sprite so that its cell (`ox`, `oy`) lands on the cell containing the 64×64
   * point (`x`, `y`). The origin defaults to the sprite's centre.
   */
  sprite(sprite: PixelSprite, x: number, y: number, ink: PixelInk, ox?: number, oy?: number): void {
    const width = Math.max(...sprite.map((row) => row.length));
    const left = toCell(x) - (ox ?? Math.floor(width / 2));
    const top = toCell(y) - (oy ?? Math.floor(sprite.length / 2));
    sprite.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx += 1) {
        const color = row[rx] === 'M' ? ink.main : row[rx] === 'D' ? ink.dark : row[rx] === 'L' ? ink.light : null;
        if (color) this.plot(left + rx, top + ry, color);
      }
    });
  }

  /** One SVG path per color, built from horizontal runs of cells. */
  toPaths(): { color: string; d: string }[] {
    const byColor = new Map<string, string[]>();
    for (let cy = 0; cy < PIXEL_GRID; cy += 1) {
      let cx = 0;
      while (cx < PIXEL_GRID) {
        const color = this.get(cx, cy);
        let end = cx + 1;
        while (end < PIXEL_GRID && this.get(end, cy) === color) end += 1;
        if (color) {
          const runs = byColor.get(color) ?? [];
          runs.push(`M${cx} ${cy}h${end - cx}v1h${cx - end}z`);
          byColor.set(color, runs);
        }
        cx = end;
      }
    }
    return [...byColor].map(([color, runs]) => ({ color, d: runs.join('') }));
  }
}
