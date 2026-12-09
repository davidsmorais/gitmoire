import { GITMOIRE_PATH } from '@darkmagicstudios/design-system';
import { drawAvatarCircle, type StatsCard } from '@/features/stats/exportFiles';
import type { ReplayPalette } from './draw';

export const SLIDE_SECONDS = 3;

const hslOf = (raw: string, alpha = 1) => `hsl(${raw} / ${alpha})`;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOut = (t: number) => 1 - (1 - t) ** 3;

const fit = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number) => {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
};

export interface SlideInput {
  palette: ReplayPalette;
  card: StatsCard;
  index: number;
  total: number;
  localFrame: number;
  fps: number;
  width: number;
  height: number;
}

export function drawSlide(ctx: CanvasRenderingContext2D, input: SlideInput) {
  const { palette, card, index, total, localFrame, fps, width: w, height: h } = input;
  const s = Math.min(w, h) / 1080;
  const wide = w > h;
  const padX = 90 * s;
  const reveal = easeOut(clamp01(localFrame / (0.45 * fps)));
  const fadeOut = 1 - clamp01((localFrame - (SLIDE_SECONDS - 0.3) * fps) / (0.3 * fps));
  const alpha = reveal * (index === total - 1 ? 1 : fadeOut);

  ctx.save();
  ctx.fillStyle = hslOf(palette.background);
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
  glow.addColorStop(0, hslOf(palette.accent, 0.22));
  glow.addColorStop(0.6, hslOf(palette.glow, 0.06));
  glow.addColorStop(1, hslOf(palette.background, 0.9));
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.globalAlpha = alpha;
  ctx.translate(0, (1 - reveal) * 28 * s);
  ctx.textBaseline = 'alphabetic';
  const markSize = 30 * s;
  ctx.save();
  ctx.translate(padX, 90 * s - markSize + 4 * s);
  ctx.scale(markSize / 512, markSize / 512);
  ctx.fillStyle = hslOf(palette.accent);
  ctx.fill(new Path2D(GITMOIRE_PATH), 'evenodd');
  ctx.restore();
  const identity = card.identity ?? null;
  let headerMax = w - padX * 2 - markSize - 12 * s;
  if (identity) {
    const chip = 40 * s;
    ctx.font = `600 ${20 * s}px ${palette.fontSans}`;
    const nameText = fit(ctx, identity.name, w * 0.26);
    const chipLeft = w - padX - chip - 12 * s - ctx.measureText(nameText).width;
    const chipTop = 90 * s - chip / 2 - 6 * s;
    drawAvatarCircle(ctx, identity.avatar, identity.name, chipLeft, chipTop, chip, hslOf(palette.muted, 0.18), hslOf(palette.accent, 0.5), hslOf(palette.foreground), palette.fontSans);
    ctx.fillStyle = hslOf(palette.foreground);
    ctx.font = `600 ${20 * s}px ${palette.fontSans}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(nameText, chipLeft + chip + 12 * s, chipTop + chip / 2 + 1);
    ctx.textBaseline = 'alphabetic';
    headerMax = Math.min(headerMax, chipLeft - 20 * s - padX - markSize - 12 * s);
  }
  ctx.fillStyle = hslOf(palette.gold, 0.9);
  ctx.font = `700 ${18 * s}px ${palette.fontMono}`;
  ctx.fillText(fit(ctx, `GITMOIRE · ${card.subtitle.toUpperCase()}`, headerMax), padX + markSize + 12 * s, 90 * s);
  ctx.fillStyle = hslOf(palette.foreground);
  ctx.font = `700 ${50 * s}px ${palette.fontSans}`;
  ctx.fillText(fit(ctx, card.title, w - padX * 2), padX, 160 * s);

  const tiles = card.tiles.slice(0, 5);
  const columns = Math.max(1, wide ? Math.min(tiles.length, 4) : Math.min(tiles.length, 2));
  const gap = 20 * s;
  const tileW = (w - padX * 2 - gap * (columns - 1)) / columns;
  const tileH = (wide ? 120 : 150) * s;
  const tileTop = 210 * s;
  tiles.forEach((tile, i) => {
    const x = padX + (i % columns) * (tileW + gap);
    const y = tileTop + Math.floor(i / columns) * (tileH + gap);
    ctx.fillStyle = hslOf(palette.muted, 0.1);
    ctx.fillRect(x, y, tileW, tileH);
    ctx.strokeStyle = hslOf(palette.accent, 0.4);
    ctx.lineWidth = 1.5 * s;
    ctx.strokeRect(x, y, tileW, tileH);
    ctx.fillStyle = hslOf(palette.foreground);
    ctx.font = `700 ${46 * s}px ${palette.fontMono}`;
    ctx.fillText(fit(ctx, tile.value, tileW - 36 * s), x + 18 * s, y + tileH * 0.55);
    ctx.fillStyle = hslOf(palette.muted);
    ctx.font = `500 ${17 * s}px ${palette.fontMono}`;
    ctx.fillText(fit(ctx, tile.label, tileW - 36 * s), x + 18 * s, y + tileH - 20 * s);
  });

  const tileRows = Math.ceil(tiles.length / columns);
  const rowsTop = tileTop + tileRows * (tileH + gap) + 56 * s;
  if (card.section && card.section.rows.length > 0) {
    const rows = card.section.rows.slice(0, 5);
    ctx.fillStyle = hslOf(palette.muted);
    ctx.font = `600 ${17 * s}px ${palette.fontMono}`;
    ctx.fillText(fit(ctx, card.section.title.toUpperCase(), w - padX * 2), padX, rowsTop - 18 * s);
    const rowH = Math.min(58 * s, Math.max(36 * s, (h - rowsTop - 90 * s) / rows.length));
    const barX = padX + w * 0.3;
    const barW = w - barX - padX - 150 * s;
    const max = Math.max(1, ...rows.map((row) => row.value));
    rows.forEach((row, i) => {
      const y = rowsTop + i * rowH;
      const grow = easeOut(clamp01((localFrame - (0.3 + i * 0.12) * fps) / (0.6 * fps)));
      const badge = Math.min(30 * s, rowH - 8 * s);
      const labelX = row.avatar ? padX + badge + 12 * s : padX;
      if (row.avatar) drawAvatarCircle(ctx, row.avatar, row.label, padX, y + rowH / 2 - badge / 2, badge, hslOf(palette.muted, 0.18), hslOf(palette.accent, 0.5), hslOf(palette.foreground), palette.fontSans);
      ctx.fillStyle = hslOf(palette.foreground);
      ctx.font = `500 ${20 * s}px ${palette.fontSans}`;
      ctx.fillText(fit(ctx, row.label, w * 0.3 - 20 * s - (labelX - padX)), labelX, y + rowH / 2 + 6 * s);
      ctx.fillStyle = hslOf(palette.muted, 0.18);
      ctx.fillRect(barX, y + rowH / 2 - 6 * s, barW, 12 * s);
      const bar = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      bar.addColorStop(0, hslOf(palette.accent));
      bar.addColorStop(1, hslOf(palette.gold));
      ctx.fillStyle = bar;
      ctx.fillRect(barX, y + rowH / 2 - 6 * s, Math.max(4 * s, (row.value / max) * barW * grow), 12 * s);
      ctx.fillStyle = hslOf(palette.muted);
      ctx.font = `500 ${19 * s}px ${palette.fontMono}`;
      ctx.textAlign = 'right';
      ctx.fillText(fit(ctx, row.text, 140 * s), w - padX, y + rowH / 2 + 6 * s);
      ctx.textAlign = 'left';
    });
  }

  ctx.fillStyle = hslOf(palette.muted);
  ctx.font = `500 ${18 * s}px ${palette.fontMono}`;
  ctx.fillText(fit(ctx, card.rangeLabel, w - padX * 2 - 120 * s), padX, h - 56 * s);
  ctx.textAlign = 'right';
  ctx.fillText(`${index + 1} / ${total}`, w - padX, h - 56 * s);
  ctx.textAlign = 'left';
  ctx.restore();
}
