import { revealedCount, type ReplayModel, type ReplayNode } from '@darkmagicstudios/core';
import { GITMOIRE_PATH } from '@darkmagicstudios/design-system';
import type { StatsCard } from '@/features/stats/exportFiles';
import { findCaptionNode, type ScheduledCaption } from '@/features/replay/captions';
import { drawSlide, SLIDE_SECONDS } from './drawSlide';

export interface ReplayPalette {
  background: string;
  foreground: string;
  muted: string;
  accent: string;
  glow: string;
  gold: string;
  lanes: string[];
  fontSans: string;
  fontMono: string;
}

export interface ReplayFrameInput {
  model: ReplayModel;
  palette: ReplayPalette;
  title: string;
  logo?: CanvasImageSource | null;
  slides?: StatsCard[];
  captions?: ScheduledCaption[];
  avatars?: Record<string, CanvasImageSource>;
  focusAuthors?: string[];
  sourceLogos?: Record<number, CanvasImageSource>;
  frame: number;
  fps: number;
  durationInFrames: number;
  width: number;
  height: number;
}

const TAU = Math.PI * 2;
const RUNE_STROKES: [number, number, number, number][] = [
  [0, -0.5, 0.35, -0.2],
  [0, -0.5, -0.35, -0.2],
  [0, -0.15, 0.35, 0.15],
  [0, -0.15, -0.35, 0.15],
  [0, 0.2, 0.35, 0.5],
  [0, 0.2, -0.35, 0.5],
  [0.35, -0.2, 0, 0.1],
  [-0.35, -0.2, 0, 0.1],
];
const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });

export const hsl = (raw: string, alpha = 1) => `hsl(${raw} / ${alpha})`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeOutBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;

const hash = (n: number) => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35);
  return (x ^ (x >>> 16)) >>> 0;
};

const rand = (seed: number) => hash(seed) / 4294967296;

export function replayTiming(fps: number, durationInFrames: number) {
  const intro = Math.min(1.2 * fps, durationInFrames * 0.12);
  const outro = Math.min(1.5 * fps, durationInFrames * 0.15);
  return { intro, grow: Math.max(1, durationInFrames - intro - outro) };
}

function drawRune(ctx: CanvasRenderingContext2D, seed: number, x: number, y: number, size: number, rotation = 0) {
  const bits = hash(seed);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  ctx.moveTo(0, -size / 2);
  ctx.lineTo(0, size / 2);
  let drawn = 0;
  for (let i = 0; i < RUNE_STROKES.length && drawn < 3; i++) {
    if (((bits >>> (i * 3)) & 3) !== 0) continue;
    const [ax, ay, bx, by] = RUNE_STROKES[i];
    ctx.moveTo(ax * size, ay * size);
    ctx.lineTo(bx * size, by * size);
    drawn++;
  }
  if (drawn === 0) {
    const [ax, ay, bx, by] = RUNE_STROKES[bits % RUNE_STROKES.length];
    ctx.moveTo(ax * size, ay * size);
    ctx.lineTo(bx * size, by * size);
  }
  ctx.stroke();
  ctx.restore();
}

function drawMoire(ctx: CanvasRenderingContext2D, input: ReplayFrameInput, s: number, t: number) {
  const { width: w, height: h, palette } = input;
  const maxR = Math.hypot(w, h) * 0.75;
  const gap = 9 * s;
  const centers: [number, number, string][] = [
    [w * 0.5 + Math.cos(t * 0.35) * w * 0.07, h * 0.5 + Math.sin(t * 0.27) * h * 0.06, palette.accent],
    [w * 0.5 - Math.cos(t * 0.31) * w * 0.07, h * 0.5 - Math.sin(t * 0.23) * h * 0.06, palette.glow],
  ];
  ctx.lineWidth = 1.3 * s;
  for (const [cx, cy, color] of centers) {
    ctx.strokeStyle = hsl(color, 0.075);
    ctx.beginPath();
    for (let r = gap; r < maxR; r += gap) {
      ctx.moveTo(cx + r, cy);
      ctx.arc(cx, cy, r, 0, TAU);
    }
    ctx.stroke();
  }
}

function drawHexagram(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rotation: number) {
  ctx.beginPath();
  for (const offset of [0, Math.PI]) {
    for (let i = 0; i <= 3; i++) {
      const a = rotation + offset + (i * TAU) / 3 - Math.PI / 2;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.stroke();
}

function drawSigil(ctx: CanvasRenderingContext2D, input: ReplayFrameInput, s: number, t: number, drawIn: number, glow: number) {
  const { width: w, height: h, palette } = input;
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.42;
  const rot = t * 0.12;
  const sweep = TAU * easeOut(drawIn);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = hsl(palette.glow, 0.14 + glow * 0.12);
  ctx.lineWidth = 2 * s;
  for (const k of [1, 0.86, 0.36]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * k, rot - Math.PI / 2, rot - Math.PI / 2 + sweep);
    ctx.stroke();
  }
  ctx.globalAlpha = drawIn;
  drawHexagram(ctx, cx, cy, r * 0.84, -rot * 0.6);
  ctx.strokeStyle = hsl(palette.gold, 0.18 + glow * 0.14);
  ctx.lineWidth = 1.8 * s;
  const runes = 32;
  for (let i = 0; i < runes; i++) {
    const a = rot + (i * TAU) / runes;
    drawRune(ctx, i + 7, cx + Math.cos(a) * r * 0.93, cy + Math.sin(a) * r * 0.93, r * 0.07, a + Math.PI / 2);
  }
  ctx.restore();
}

function drawDrift(ctx: CanvasRenderingContext2D, input: ReplayFrameInput, s: number, t: number) {
  const { width: w, height: h, palette } = input;
  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const speed = 12 + rand(i * 5 + 1) * 30;
    const x = rand(i * 5 + 2) * w + Math.sin(t * 0.6 + i) * 18 * s;
    const y = (((rand(i * 5 + 3) * h - t * speed * s) % (h + 80 * s)) + h + 80 * s) % (h + 80 * s) - 40 * s;
    ctx.strokeStyle = hsl(i % 3 === 0 ? palette.gold : palette.glow, 0.06 + rand(i * 5 + 4) * 0.12);
    ctx.lineWidth = 1.6 * s;
    drawRune(ctx, i * 13, x, y, (14 + rand(i) * 18) * s, Math.sin(t * 0.4 + i) * 0.4);
  }
  ctx.restore();
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, input: ReplayFrameInput, s: number, alpha: number, sigil: boolean) {
  const { palette } = input;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `600 ${15 * s}px ${palette.fontMono}`;
  const pad = 8 * s;
  const icon = sigil ? 16 * s : 0;
  const tw = ctx.measureText(text).width;
  const bw = tw + pad * 2 + icon;
  const bh = 26 * s;
  const bx = x - bw / 2;
  const by = y - bh / 2;
  ctx.fillStyle = hsl(palette.background, 0.85);
  ctx.strokeStyle = hsl(color, 0.9);
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, bh / 2);
  ctx.fill();
  ctx.stroke();
  if (sigil) {
    ctx.lineWidth = 1.3 * s;
    drawHexagram(ctx, bx + pad + 5 * s, y, 6 * s, 0);
  }
  ctx.fillStyle = hsl(color);
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + pad + icon, y + 1 * s);
  ctx.restore();
}

const truncate = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const CAPTION_FADE_SECONDS = 0.4;

const fitText = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return `${text.slice(0, lo).trimEnd()}…`;
};

function activeCaption(captions: ScheduledCaption[] | undefined, progress: number, fps: number, grow: number) {
  if (!captions) return null;
  const caption = captions.find((c) => progress >= c.start && progress <= c.end);
  if (!caption) return null;
  const fade = Math.min((CAPTION_FADE_SECONDS * fps) / Math.max(1, grow), (caption.end - caption.start) * 0.3);
  const alpha = fade > 0 ? Math.min(clamp01((progress - caption.start) / fade), clamp01((caption.end - progress) / fade)) : 1;
  return { caption, alpha, enter: fade > 0 ? clamp01((progress - caption.start) / fade) : 1 };
}

function drawCaption(ctx: CanvasRenderingContext2D, input: ReplayFrameInput, s: number, caption: ScheduledCaption, alpha: number, enter: number) {
  const { palette, width: w, height: h } = input;
  const padX = 90 * s;
  const avatar = caption.email ? input.avatars?.[caption.email.toLowerCase()] : undefined;
  const avatarSize = 72 * s;
  const pad = 22 * s;
  const maxBoxW = w - padX * 2;
  const boxH = 128 * s;
  const lift = (1 - easeOut(enter)) * 18 * s;
  const boxY = h - 175 * s - boxH + lift;
  const textX = padX + pad + 6 * s + (avatar ? avatarSize + 18 * s : 0);
  const textMax = padX + maxBoxW - pad - textX;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  ctx.font = `800 ${52 * s}px ${palette.fontSans}`;
  const value = fitText(ctx, caption.value, Math.min(textMax, 760 * s));
  const valueW = ctx.measureText(value).width;
  ctx.font = `500 ${21 * s}px ${palette.fontSans}`;
  const detail = caption.detail ? fitText(ctx, caption.detail, Math.min(textMax, 760 * s)) : null;
  const detailW = detail ? ctx.measureText(detail).width : 0;
  ctx.font = `700 ${16 * s}px ${palette.fontMono}`;
  const eyebrow = fitText(ctx, caption.eyebrow, textMax);
  const eyebrowW = ctx.measureText(eyebrow).width;
  const boxW = Math.min(maxBoxW, textX - padX + Math.max(valueW, detailW, eyebrowW) + pad);

  ctx.fillStyle = hsl(palette.background, 0.82);
  ctx.strokeStyle = hsl(palette.accent, 0.5);
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.roundRect(padX, boxY, boxW, boxH, 14 * s);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = hsl(palette.accent);
  ctx.beginPath();
  ctx.roundRect(padX, boxY + 14 * s, 5 * s, boxH - 28 * s, 3 * s);
  ctx.fill();

  if (avatar) {
    const cx = padX + pad + 6 * s + avatarSize / 2;
    const cy = boxY + boxH / 2;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, avatarSize / 2, 0, TAU);
    ctx.clip();
    ctx.drawImage(avatar, cx - avatarSize / 2, cy - avatarSize / 2, avatarSize, avatarSize);
    ctx.restore();
    ctx.strokeStyle = hsl(palette.gold, 0.8);
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.arc(cx, cy, avatarSize / 2, 0, TAU);
    ctx.stroke();
  }

  ctx.fillStyle = hsl(palette.accent);
  ctx.font = `700 ${16 * s}px ${palette.fontMono}`;
  ctx.fillText(eyebrow, textX, boxY + 30 * s);
  ctx.fillStyle = hsl(palette.foreground);
  ctx.font = `800 ${52 * s}px ${palette.fontSans}`;
  ctx.fillText(value, textX, boxY + (detail ? 82 : 92) * s);
  if (detail) {
    ctx.fillStyle = hsl(palette.muted);
    ctx.font = `500 ${21 * s}px ${palette.fontSans}`;
    ctx.fillText(detail, textX, boxY + 112 * s);
  }
  ctx.restore();
}

export function replayProgress(fps: number, durationInFrames: number, frame: number) {
  const { intro, grow } = replayTiming(fps, durationInFrames);
  return clamp01((frame - intro) / grow);
}

function drawSourceBands(
  ctx: CanvasRenderingContext2D,
  input: ReplayFrameInput,
  s: number,
  top: number,
  laneGap: number,
  x0: number,
  shown: number,
  nodeFrame: (node: ReplayNode) => number,
  current: ReplayNode | null,
) {
  const { bands, nodes } = input.model;
  if (bands.length < 2) return;
  for (const band of bands) {
    if (band.firstIndex >= shown) continue;
    const first = nodes[band.firstIndex];
    if (!first) continue;
    const alpha = clamp01((input.frame - nodeFrame(first)) / (0.5 * input.fps)) * (current?.source === band.index ? 1 : 0.7);
    if (alpha <= 0) continue;
    const color = hsl(input.palette.lanes[band.index % input.palette.lanes.length]);
    const yTop = top + band.laneStart * laneGap;
    const yBottom = top + (band.laneStart + band.laneCount - 1) * laneGap;
    const y = (yTop + yBottom) / 2;
    const tile = Math.min(56 * s, Math.max(16 * s, band.laneCount * laneGap * 0.9));
    const bx = x0 - tile - 12 * s;
    const by = y - tile / 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2 * s;
    ctx.beginPath();
    ctx.moveTo(x0 - 4 * s, yTop);
    ctx.lineTo(x0 - 4 * s, yBottom);
    ctx.stroke();
    ctx.fillStyle = hsl(input.palette.background, 0.9);
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.roundRect(bx, by, tile, tile, Math.min(8 * s, tile / 2));
    ctx.fill();
    ctx.stroke();
    const logo = input.sourceLogos?.[band.index];
    if (logo) {
      const natural = logo as { width?: number; height?: number };
      const ratio = natural.width && natural.height ? natural.width / natural.height : 1;
      const room = tile - 10 * s;
      const drawW = ratio >= 1 ? room : room * ratio;
      const drawH = ratio >= 1 ? room / ratio : room;
      ctx.drawImage(logo, bx + (tile - drawW) / 2, by + (tile - drawH) / 2, drawW, drawH);
    } else {
      ctx.fillStyle = color;
      ctx.font = `700 ${Math.max(11 * s, tile * 0.5)}px ${input.palette.fontMono}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(band.label.slice(0, 1).toUpperCase(), bx + tile / 2, by + tile / 2 + s);
    }
    ctx.restore();
  }
}

export function drawReplayFrame(ctx: CanvasRenderingContext2D, input: ReplayFrameInput) {
  const slides = input.slides ?? [];
  const slideFrames = Math.round(SLIDE_SECONDS * input.fps);
  const graphFrames = input.durationInFrames - slides.length * slideFrames;
  if (slides.length === 0 || graphFrames < 1) {
    drawGraphFrame(ctx, input);
    return;
  }
  if (input.frame < graphFrames) {
    drawGraphFrame(ctx, { ...input, durationInFrames: graphFrames });
    return;
  }
  const offset = input.frame - graphFrames;
  const index = Math.min(slides.length - 1, Math.floor(offset / slideFrames));
  drawSlide(ctx, {
    palette: input.palette,
    card: slides[index],
    index,
    total: slides.length,
    localFrame: offset - index * slideFrames,
    fps: input.fps,
    width: input.width,
    height: input.height,
  });
}

function drawGraphFrame(ctx: CanvasRenderingContext2D, input: ReplayFrameInput) {
  const { model, palette, frame, fps, durationInFrames, width: w, height: h } = input;
  const s = Math.min(w, h) / 1080;
  const t = frame / fps;
  const { intro, grow } = replayTiming(fps, durationInFrames);
  const progress = clamp01((frame - intro) / grow);
  const outro = clamp01((frame - intro - grow) / Math.max(1, durationInFrames - intro - grow));
  const nodes = model.nodes;
  const focus = input.focusAuthors?.length ? new Set(input.focusAuthors.map((name) => name.trim().toLowerCase())) : null;
  const n = nodes.length;

  ctx.save();
  ctx.fillStyle = hsl(palette.background);
  ctx.fillRect(0, 0, w, h);
  const vignette = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
  vignette.addColorStop(0, hsl(palette.accent, 0.22));
  vignette.addColorStop(0.6, hsl(palette.accent, 0.05));
  vignette.addColorStop(1, hsl(palette.background, 0.9));
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  if (input.logo) {
    const size = Math.min(w, h) * 0.7;
    ctx.save();
    ctx.globalAlpha = 0.08;
    ctx.drawImage(input.logo, (w - size) / 2, (h - size) / 2, size, size);
    ctx.restore();
  }
  drawMoire(ctx, input, s, t);
  drawSigil(ctx, input, s, t, clamp01(frame / Math.max(1, intro)), outro);
  drawDrift(ctx, input, s, t);

  const shown = n === 0 ? 0 : revealedCount(model, progress);
  let head = Math.max(0, shown - 1);
  if (shown > 0 && shown < n) {
    const a = nodes[shown - 1].at;
    const b = nodes[shown].at;
    head += b > a ? clamp01((progress - a) / (b - a)) : 0;
  }

  const padX = 90 * s;
  const x0 = padX;
  const x1 = w - padX;
  const y0 = 190 * s;
  const y1 = h - 230 * s;
  const laneGap = Math.min(64 * s, (y1 - y0) / Math.max(1, model.maxLane));
  const graphH = model.maxLane * laneGap;
  const top = (y0 + y1) / 2 - graphH / 2;
  const areaW = x1 - x0;
  const spacing = n > 1 ? Math.min(140 * s, Math.max(26 * s, areaW / (n - 1))) : 0;
  const fullW = (n - 1) * spacing;
  const camera = fullW <= areaW ? 0 : Math.min(fullW - areaW, Math.max(0, head * spacing - areaW * 0.78));
  const xOf = (i: number) => x0 + i * spacing - camera;
  const yOf = (node: ReplayNode) => top + node.lane * laneGap;
  const lane = (c: number) => palette.lanes[c % palette.lanes.length];
  const headX = xOf(head);
  const nodeFrame = (node: ReplayNode) => intro + node.at * grow;

  if (shown > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, headX + 1, h);
    ctx.clip();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pass of [0, 1]) {
      ctx.lineWidth = (pass === 0 ? 10 : 3) * s;
      for (let i = 1; i < n; i++) {
        const child = nodes[i];
        if (child.parents.length === 0) continue;
        const xc = xOf(i);
        child.parents.forEach((p, j) => {
          if (p > head) return;
          const parent = nodes[p];
          const xp = xOf(p);
          if (xc < -spacing || xp > w + spacing) return;
          const yp = yOf(parent);
          const yc = yOf(child);
          const edge = child.edges[j] ?? child.edges[0];
          const yl = top + edge.lane * laneGap;
          ctx.strokeStyle = hsl(lane(edge.color), pass === 0 ? 0.18 : 0.95);
          const d = Math.min(spacing, (xc - xp) / 2);
          ctx.beginPath();
          ctx.moveTo(xp, yp);
          if (yl !== yp) ctx.bezierCurveTo(xp + d * 0.5, yp, xp + d * 0.5, yl, xp + d, yl);
          ctx.lineTo(yl !== yc ? xc - d : xc, yl);
          if (yl !== yc) ctx.bezierCurveTo(xc - d * 0.5, yl, xc - d * 0.5, yc, xc, yc);
          ctx.stroke();
        });
      }
    }
    ctx.restore();
  }

  for (let i = 0; i < shown; i++) {
    const node = nodes[i];
    const x = xOf(i);
    if (x < -60 * s || x > w + 60 * s) continue;
    const y = yOf(node);
    const age = frame - nodeFrame(node);
    const pop = easeOutBack(clamp01(age / (0.35 * fps)));
    const color = lane(node.color);
    const r = 6 * s * pop;
    if ((node.isMerge || node.isFork) && age < 0.9 * fps) {
      const k = clamp01(age / (0.9 * fps));
      ctx.strokeStyle = hsl(node.isMerge ? palette.gold : palette.glow, 1 - k);
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(x, y, 8 * s + k * 46 * s, 0, TAU);
      ctx.stroke();
      ctx.save();
      ctx.globalAlpha = 1 - k;
      drawHexagram(ctx, x, y, 8 * s + k * 30 * s, k * 1.5);
      ctx.restore();
    }
    ctx.save();
    if (focus && !focus.has(node.author.trim().toLowerCase())) ctx.globalAlpha = 0.22;
    ctx.fillStyle = hsl(color, 0.25);
    ctx.beginPath();
    ctx.arc(x, y, r * 2.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = node.isMerge ? hsl(palette.background) : hsl(color);
    ctx.strokeStyle = hsl(color);
    ctx.lineWidth = 2.5 * s;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  for (let i = 0; i < shown; i++) {
    const node = nodes[i];
    if (node.refs.length === 0) continue;
    const x = xOf(i);
    if (x < -200 * s || x > w + 200 * s) continue;
    const y = yOf(node);
    const alpha = clamp01((frame - nodeFrame(node)) / (0.4 * fps));
    const tags = node.refs.filter((r) => r.kind === 'tag').slice(0, 2);
    const branches = node.refs.filter((r) => r.kind === 'localBranch' || r.kind === 'head').slice(0, 2);
    tags.forEach((ref, k) => {
      label(ctx, truncate(ref.shorthand, 22), x, y - (30 + k * 30) * s, palette.gold, input, s, alpha, true);
    });
    branches.forEach((ref, k) => {
      label(ctx, truncate(ref.shorthand, 22), x, y + (30 + k * 30) * s, lane(node.color), input, s, alpha, false);
    });
  }

  const current = shown > 0 ? nodes[shown - 1] : null;
  drawSourceBands(ctx, input, s, top, laneGap, x0, shown, nodeFrame, current);
  if (current) {
    const x = xOf(shown - 1);
    const y = yOf(current);
    const pulse = 0.5 + 0.5 * Math.sin(t * 6);
    const orb = ctx.createRadialGradient(x, y, 0, x, y, 34 * s);
    orb.addColorStop(0, hsl(palette.foreground, 0.9));
    orb.addColorStop(0.3, hsl(palette.glow, 0.55 + pulse * 0.2));
    orb.addColorStop(1, hsl(palette.glow, 0));
    ctx.fillStyle = orb;
    ctx.beginPath();
    ctx.arc(x, y, 34 * s, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = hsl(palette.gold, 0.7);
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.arc(x, y, 20 * s, t * 2, t * 2 + TAU * 0.7);
    ctx.stroke();
    for (let k = 0; k < 6; k++) {
      const a = t * 1.5 + (k * TAU) / 6;
      drawRune(ctx, k + 101, x + Math.cos(a) * 28 * s, y + Math.sin(a) * 28 * s, 7 * s, a);
    }
  }

  const live = activeCaption(input.captions, progress, fps, grow);
  if (live) {
    const idx = findCaptionNode(model, live.caption);
    if (idx >= 0 && idx < shown) {
      const x = xOf(idx);
      const y = yOf(nodes[idx]);
      const beat = (t * 1.4) % 1;
      ctx.save();
      ctx.globalAlpha = live.alpha;
      ctx.strokeStyle = hsl(palette.gold, 1 - beat);
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.arc(x, y, 14 * s + beat * 34 * s, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = hsl(palette.gold, 0.9);
      ctx.lineWidth = 2.5 * s;
      ctx.beginPath();
      ctx.arc(x, y, 13 * s, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.textBaseline = 'alphabetic';
  let textX = padX;
  if (input.logo) {
    const badge = 96 * s;
    const natural = input.logo as { width?: number; height?: number };
    const ratio = natural.width && natural.height ? natural.width / natural.height : 1;
    const drawW = ratio >= 1 ? badge * 0.8 : badge * 0.8 * ratio;
    const drawH = ratio >= 1 ? (badge * 0.8) / ratio : badge * 0.8;
    ctx.fillStyle = hsl(palette.muted, 0.12);
    ctx.fillRect(padX, 40 * s, badge, badge);
    ctx.strokeStyle = hsl(palette.muted, 0.35);
    ctx.lineWidth = 1.5 * s;
    ctx.strokeRect(padX, 40 * s, badge, badge);
    ctx.drawImage(input.logo, padX + (badge - drawW) / 2, 40 * s + (badge - drawH) / 2, drawW, drawH);
    textX = padX + badge + 24 * s;
  }
  const markSize = 30 * s;
  ctx.save();
  ctx.translate(textX, 76 * s - markSize + 4 * s);
  ctx.scale(markSize / 512, markSize / 512);
  ctx.fillStyle = hsl(palette.accent);
  ctx.fill(new Path2D(GITMOIRE_PATH), 'evenodd');
  ctx.restore();
  ctx.fillStyle = hsl(palette.gold, 0.9);
  ctx.font = `700 ${18 * s}px ${palette.fontMono}`;
  ctx.fillText('GITMOIRE · REPLAY', textX + markSize + 12 * s, 76 * s);
  ctx.fillStyle = hsl(palette.foreground);
  ctx.font = `700 ${46 * s}px ${palette.fontSans}`;
  ctx.fillText(truncate(input.title, input.logo ? 28 : 36), textX, 130 * s);
  if (n > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = hsl(palette.muted);
    ctx.font = `500 ${20 * s}px ${palette.fontMono}`;
    ctx.fillText(`${DATE_FORMAT.format(nodes[0].time * 1000)} → ${DATE_FORMAT.format(nodes[n - 1].time * 1000)}`, w - padX, 76 * s);
    ctx.textAlign = 'left';
  }

  if (current) {
    let merges = 0;
    let tags = 0;
    for (let i = 0; i < shown; i++) {
      if (nodes[i].isMerge) merges++;
      tags += nodes[i].refs.filter((r) => r.kind === 'tag').length;
    }
    const base = h - 120 * s;
    ctx.fillStyle = hsl(palette.foreground);
    ctx.font = `700 ${34 * s}px ${palette.fontMono}`;
    ctx.fillText(DATE_FORMAT.format(current.time * 1000), padX, base);
    ctx.fillStyle = hsl(palette.muted);
    ctx.font = `500 ${20 * s}px ${palette.fontSans}`;
    ctx.fillText(truncate(`${current.shortOid}  ${current.summary} — ${current.author}`, Math.floor(w / (12 * s))), padX, base + 38 * s);
    ctx.textAlign = 'right';
    ctx.fillStyle = hsl(palette.foreground);
    ctx.font = `700 ${34 * s}px ${palette.fontMono}`;
    const count = Math.round((model.total * shown) / n);
    ctx.fillText(`${count.toLocaleString('en-US')} commits`, w - padX, base);
    ctx.fillStyle = hsl(palette.muted);
    ctx.font = `500 ${20 * s}px ${palette.fontMono}`;
    ctx.fillText(`${merges} merges · ${tags} tags`, w - padX, base + 38 * s);
    ctx.textAlign = 'left';
  }

  if (live) drawCaption(ctx, input, s, live.caption, live.alpha, live.enter);

  const barY = h - 44 * s;
  ctx.fillStyle = hsl(palette.muted, 0.2);
  ctx.fillRect(padX, barY, w - padX * 2, 3 * s);
  const bar = ctx.createLinearGradient(padX, 0, w - padX, 0);
  bar.addColorStop(0, hsl(palette.accent));
  bar.addColorStop(1, hsl(palette.gold));
  ctx.fillStyle = bar;
  ctx.fillRect(padX, barY, (w - padX * 2) * progress, 3 * s);

  ctx.restore();
}
