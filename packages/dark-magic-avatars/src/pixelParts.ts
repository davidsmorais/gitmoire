import { BODY_ANCHORS } from './parts.js';
import { partColors, sanitizeHexColor, WIZARD_FALLBACK_COLOR } from './palette.js';
import {
  ellipseMask,
  PixelCanvas,
  polygonMask,
  unionMask,
  type PixelInk,
  type PixelMask,
  type PixelSprite,
} from './pixel.js';
import {
  DRAW_ORDER,
  type BodyAnchor,
  type BodyId,
  type CapeId,
  type EyesId,
  type HatId,
  type MouthId,
  type PartKey,
  type StaffId,
  type WizardAvatar,
} from './types.js';

/** Draws one 8-bit part onto the shared canvas. */
export type PixelPartRenderer = (canvas: PixelCanvas, ink: PixelInk, a: BodyAnchor) => void;

const VIEW_MIN = 2;
const VIEW_MAX = 62;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Mixes `hex` toward white; used for the 8-bit highlight pixels. */
export function tintColor(hex: string, amount = 0.45): string {
  const clean = sanitizeHexColor(hex, WIZARD_FALLBACK_COLOR);
  const channel = (offset: number) => {
    const value = parseInt(clean.slice(offset, offset + 2), 16);
    return Math.round(value + (255 - value) * amount)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${channel(1)}${channel(3)}${channel(5)}`.toUpperCase();
}

/** Main, outline and highlight colors for an 8-bit part. */
export function pixelInk(color: string): PixelInk {
  const { main, dark } = partColors(color);
  return { main, dark, light: tintColor(main) };
}

/* ── Body ─────────────────────────────────────────────────────────────── */

const SHINE: PixelSprite = ['LL', 'L.'];

function body(mask: PixelMask, shine: readonly [number, number]): PixelPartRenderer {
  return (canvas, ink) => {
    canvas.shape(mask, ink);
    canvas.sprite(SHINE, shine[0], shine[1], ink, 0, 0);
  };
}

const ghostHem = (x: number) => {
  const phase = (((x - 18) % 8) + 8) % 8;
  return 52 + 4 * (1 - Math.abs(phase - 4) / 4);
};

const dropHalfWidth = (y: number) => (y >= 46 ? 0 : 14 * ((y - 25) / 21) ** 0.7);

export const PIXEL_BODY_PARTS: Record<BodyId, PixelPartRenderer> = {
  round: body(ellipseMask(32, 43, 16.5, 14.5), [22, 34]),
  tall: body(
    unionMask(ellipseMask(32, 35, 11.5, 11.5), ellipseMask(32, 46, 11.5, 11.5), polygonMask([[20.5, 35], [43.5, 35], [43.5, 46], [20.5, 46]])),
    [26, 28],
  ),
  pear: body(unionMask(ellipseMask(32, 35, 9.5, 8.5), ellipseMask(32, 49, 16.5, 8.5)), [27, 30]),
  squat: body(ellipseMask(32, 47, 19.5, 10.5), [20, 41]),
  ghost: body(
    unionMask(ellipseMask(32, 39, 14.5, 14.5), (x, y) => x >= 17.5 && x <= 46.5 && y >= 39 && y <= ghostHem(x)),
    [22, 30],
  ),
  drop: body(
    unionMask(ellipseMask(32, 46, 14.5, 11.5), (x, y) => y >= 24 && y < 46 && Math.abs(x - 32) <= dropHalfWidth(y) + 0.5),
    [24, 40],
  ),
};

/* ── Hat ──────────────────────────────────────────────────────────────── */

const HAT_STAR: PixelSprite = ['.D.', 'DDD', '.D.'];

function hatFrame(a: BodyAnchor) {
  const brimY = a.top + 3;
  const brimHalf = clamp((a.right - a.left) / 2 + 1, 11, 16);
  return { cx: a.cx, brimY, brimHalf, coneHalf: brimHalf - 4 };
}

const brim = (canvas: PixelCanvas, ink: PixelInk, cx: number, y: number, half: number) =>
  canvas.shape(ellipseMask(cx, y, half, 3), ink);

export const PIXEL_HAT_PARTS: Record<HatId, PixelPartRenderer> = {
  pointy: (canvas, ink, a) => {
    const { cx, brimY, brimHalf, coneHalf } = hatFrame(a);
    const tipY = Math.max(VIEW_MIN, brimY - 22);
    canvas.shape(polygonMask([[cx - coneHalf, brimY], [cx + 2, tipY], [cx + coneHalf, brimY]]), ink);
    canvas.sprite(HAT_STAR, cx, brimY - 8, ink);
    brim(canvas, ink, cx, brimY, brimHalf);
  },
  floppy: (canvas, ink, a) => {
    const { cx, brimY, brimHalf, coneHalf } = hatFrame(a);
    const tipY = Math.max(VIEW_MIN + 4, brimY - 19);
    canvas.shape(
      polygonMask([
        [cx - coneHalf, brimY],
        [cx - 3, brimY - 10],
        [cx + 4, tipY],
        [cx + 13, tipY + 6],
        [cx + 5, tipY + 7],
        [cx + coneHalf, brimY],
      ]),
      ink,
    );
    canvas.sprite(['DD', 'DD'], cx + 12, tipY + 6, ink, 0, 0);
    brim(canvas, ink, cx, brimY, brimHalf);
  },
  tall: (canvas, ink, a) => {
    const { cx, brimY, brimHalf, coneHalf } = hatFrame(a);
    const tipY = Math.max(VIEW_MIN, brimY - 28);
    canvas.shape(polygonMask([[cx - coneHalf + 1, brimY], [cx, tipY], [cx + coneHalf - 1, brimY]]), ink);
    canvas.line(cx - coneHalf + 3, brimY - 4, cx + coneHalf - 3, brimY - 4, ink.dark);
    brim(canvas, ink, cx, brimY, brimHalf - 1);
  },
  wide: (canvas, ink, a) => {
    const { cx, brimY, brimHalf, coneHalf } = hatFrame(a);
    const tipY = Math.max(VIEW_MIN, brimY - 16);
    canvas.shape(polygonMask([[cx - coneHalf, brimY], [cx + 1, tipY], [cx + coneHalf, brimY]]), ink);
    canvas.line(cx - coneHalf + 2, brimY - 3, cx + coneHalf - 2, brimY - 3, ink.dark);
    brim(canvas, ink, cx, brimY, Math.min(brimHalf + 4, 20));
  },
  hood: (canvas, ink, a) => {
    const { cx, brimY, brimHalf } = hatFrame(a);
    const half = brimHalf - 1;
    const peakY = Math.max(VIEW_MIN, brimY - 15);
    canvas.shape(
      polygonMask([
        [cx - half, brimY + 5],
        [cx - half, brimY - 2],
        [cx - 7, peakY + 4],
        [cx + 3, peakY],
        [cx + 6, brimY - 7],
        [cx + half, brimY - 2],
        [cx + half, brimY + 5],
        [cx + 5, brimY],
        [cx - 5, brimY],
      ]),
      ink,
    );
  },
  crown: (canvas, ink, a) => {
    const { cx, brimY } = hatFrame(a);
    const base = brimY + 1;
    const top = base - 10;
    canvas.shape(
      polygonMask([
        [cx - 10.5, base + 0.5],
        [cx - 10.5, top + 1],
        [cx - 5, top + 6],
        [cx, top - 1],
        [cx + 5, top + 6],
        [cx + 10.5, top + 1],
        [cx + 10.5, base + 0.5],
      ]),
      ink,
    );
    canvas.sprite(['L', 'D'], cx, base - 4, ink, 0, 0);
  },
};

/* ── Eyes ─────────────────────────────────────────────────────────────── */

const EYE_ROUND: PixelSprite = ['MMM', 'MDD', 'MDD'];
const EYE_DOT: PixelSprite = ['MM', 'MM'];
const EYE_CLOSED_DOWN: PixelSprite = ['M.M', '.M.'];
const EYE_CLOSED_UP: PixelSprite = ['.M.', 'M.M'];
const EYE_WIDE: PixelSprite = ['MMM', 'MDM', 'MDM', 'MMM'];

function eyes(left: PixelSprite, right: PixelSprite = left): PixelPartRenderer {
  return (canvas, ink, a) => {
    canvas.sprite(left, a.cx - a.eyeGap, a.eyeY, ink);
    canvas.sprite(right, a.cx + a.eyeGap, a.eyeY, ink);
  };
}

export const PIXEL_EYES_PARTS: Record<EyesId, PixelPartRenderer> = {
  round: eyes(EYE_ROUND),
  dots: eyes(EYE_DOT),
  sleepy: eyes(EYE_CLOSED_DOWN),
  wide: eyes(EYE_WIDE),
  wink: eyes(EYE_ROUND, EYE_CLOSED_UP),
  stern: (canvas, ink, a) => {
    const l = a.cx - a.eyeGap;
    const r = a.cx + a.eyeGap;
    canvas.sprite(EYE_DOT, l, a.eyeY, ink);
    canvas.sprite(EYE_DOT, r, a.eyeY, ink);
    canvas.sprite(['DD.', '..D'], l, a.eyeY - 4, ink, 1, 1);
    canvas.sprite(['.DD', 'D..'], r, a.eyeY - 4, ink, 1, 1);
  },
};

/* ── Mouth ────────────────────────────────────────────────────────────── */

function mouth(sprite: PixelSprite): PixelPartRenderer {
  return (canvas, ink, a) => canvas.sprite(sprite, a.cx, a.mouthY, ink, undefined, 0);
}

export const PIXEL_MOUTH_PARTS: Record<MouthId, PixelPartRenderer> = {
  smile: mouth(['M...M', '.MMM.']),
  grin: mouth(['DDDDD', 'DMMMD', '.DDD.']),
  o: mouth(['.D.', 'DMD', '.D.']),
  flat: mouth(['MMMM']),
  beard: (canvas, ink, { cx, mouthY: y }) => {
    const bottom = Math.min(y + 12, VIEW_MAX);
    canvas.shape(
      polygonMask([
        [cx - 9.5, y - 3.5],
        [cx - 8, y + 5],
        [cx, bottom + 0.5],
        [cx + 8, y + 5],
        [cx + 9.5, y - 3.5],
        [cx + 4, y - 1],
        [cx - 4, y - 1],
      ]),
      ink,
    );
    canvas.sprite(['D...D', '.DDD.'], cx, y - 3, ink, undefined, 0);
  },
  mustache: mouth(['..MM.MM..', '.MMMMMMM.', 'MM.....MM']),
};

/* ── Staff ────────────────────────────────────────────────────────────── */

function staffFrame(a: BodyAnchor) {
  const top = { x: clamp(a.right + 6, VIEW_MIN + 6, VIEW_MAX - 5), y: clamp(a.shoulderY - 12, VIEW_MIN + 7, VIEW_MAX) };
  const base = { x: a.right - 4, y: Math.min(VIEW_MAX - 1, a.bottom + 4) };
  return { top, base };
}

function staff(head: (canvas: PixelCanvas, ink: PixelInk, top: { x: number; y: number }) => void, shaftEndDy = 0): PixelPartRenderer {
  return (canvas, ink, a) => {
    const { top, base } = staffFrame(a);
    canvas.line(base.x, base.y, top.x, top.y + shaftEndDy, ink.dark);
    head(canvas, ink, top);
  };
}

export const PIXEL_STAFF_PARTS: Record<StaffId, PixelPartRenderer> = {
  orb: staff((canvas, ink, t) => {
    canvas.shape(ellipseMask(t.x, t.y, 4.6, 4.6), ink);
    canvas.sprite(['L'], t.x - 2, t.y - 2, ink, 0, 0);
  }),
  crystal: staff((canvas, ink, t) => canvas.sprite(['..D..', '.DMD.', 'DMLMD', 'DMMMD', '.DMD.', '..D..'], t.x, t.y, ink, 2, 3)),
  crook: staff((canvas, ink, t) => canvas.sprite(['.MMM.', 'M...M', 'M...M', '....M'], t.x, t.y - 4, ink, 4, 0)),
  star: staff((canvas, ink, t) => canvas.sprite(['..M..', '..M..', 'MMLMM', '.MMM.', '.M.M.'], t.x, t.y, ink)),
  moon: staff((canvas, ink, t) => canvas.sprite(['.MM', 'MM.', 'M..', 'MM.', '.MM'], t.x + 1, t.y, ink, 1, 2)),
  branch: staff((canvas, ink, t) => {
    canvas.line(t.x, t.y + 3, t.x - 3, t.y - 3, ink.dark);
    canvas.line(t.x, t.y + 3, t.x + 3, t.y - 4, ink.dark);
    canvas.sprite(['M', 'M'], t.x - 3, t.y - 6, ink, 0, 0);
    canvas.sprite(['M', 'M'], t.x + 3, t.y - 7, ink, 0, 0);
  }, 3),
};

/* ── Cape ─────────────────────────────────────────────────────────────── */

const CAPE_STAR: PixelSprite = ['.D.', 'DDD', '.D.'];

function capeFrame(a: BodyAnchor, flare = 7, bottom = Math.min(VIEW_MAX, a.bottom + 2)) {
  return {
    sy: a.shoulderY,
    sx0: a.left + 3,
    sx1: a.right - 3,
    by: bottom,
    bl: Math.max(VIEW_MIN, a.left - flare),
    br: Math.min(VIEW_MAX, a.right + flare),
  };
}

type CapeFrame = ReturnType<typeof capeFrame>;

function capeShape(canvas: PixelCanvas, ink: PixelInk, f: CapeFrame) {
  canvas.shape(polygonMask([[f.sx0, f.sy], [f.bl, f.by + 0.5], [f.br, f.by + 0.5], [f.sx1, f.sy]]), ink);
  canvas.line(f.bl + 3, f.by - 2, f.br - 3, f.by - 2, ink.dark);
}

export const PIXEL_CAPE_PARTS: Record<CapeId, PixelPartRenderer> = {
  classic: (canvas, ink, a) => capeShape(canvas, ink, capeFrame(a)),
  tattered: (canvas, ink, a) => {
    const f = capeFrame(a);
    const teeth = 6;
    const step = (f.br - f.bl) / teeth;
    const hem: [number, number][] = [];
    for (let i = teeth; i >= 0; i -= 1) hem.push([f.bl + step * i, i % 2 === 0 ? f.by + 0.5 : f.by - 4]);
    canvas.shape(polygonMask([[f.sx1, f.sy], [f.br, f.by + 0.5], ...hem, [f.sx0, f.sy]]), ink);
  },
  long: (canvas, ink, a) => capeShape(canvas, ink, capeFrame(a, 9, VIEW_MAX)),
  short: (canvas, ink, a) => capeShape(canvas, ink, capeFrame(a, 4, Math.round(a.shoulderY + (a.bottom - a.shoulderY) * 0.6))),
  collar: (canvas, ink, a) => {
    const f = capeFrame(a);
    capeShape(canvas, ink, f);
    canvas.shape(polygonMask([[f.sx0 + 5, f.sy + 1], [f.sx0 - 4, f.sy - 8], [f.sx0 - 1, f.sy + 4]]), ink);
    canvas.shape(polygonMask([[f.sx1 - 5, f.sy + 1], [f.sx1 + 4, f.sy - 8], [f.sx1 + 1, f.sy + 4]]), ink);
  },
  starry: (canvas, ink, a) => {
    const f = capeFrame(a);
    capeShape(canvas, ink, f);
    canvas.sprite(CAPE_STAR, f.bl + 5, f.by - 6, ink);
    canvas.sprite(CAPE_STAR, f.br - 5, f.by - 7, ink);
  },
};

export const PIXEL_PARTS: { [K in PartKey]: Record<string, PixelPartRenderer> } = {
  body: PIXEL_BODY_PARTS,
  hat: PIXEL_HAT_PARTS,
  eyes: PIXEL_EYES_PARTS,
  mouth: PIXEL_MOUTH_PARTS,
  staff: PIXEL_STAFF_PARTS,
  cape: PIXEL_CAPE_PARTS,
};

/** Draws a whole wizard onto a fresh 32×32 canvas, in the same order as the vector avatar. */
export function drawPixelWizard(avatar: WizardAvatar): PixelCanvas {
  const canvas = new PixelCanvas();
  const anchor = BODY_ANCHORS[avatar.body.id] ?? BODY_ANCHORS.round;
  for (const key of DRAW_ORDER) {
    const part = avatar[key];
    if (!part || part.id === 'none') continue;
    PIXEL_PARTS[key][part.id]?.(canvas, pixelInk(part.color), anchor);
  }
  return canvas;
}
