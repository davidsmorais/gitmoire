import { GITMOIRE_PATH } from '@darkmagicstudios/design-system';
import { readThemeTokens, themeAccents, type ShareTheme } from './shareTheme';

export type StatsCardLayout = 'landscape' | 'square' | 'portrait';

export interface StatsCardTile {
  label: string;
  value: string;
}

export interface StatsCardRow {
  label: string;
  value: number;
  text: string;
  logoUrl?: string | null;
}

export interface StatsCard {
  title: string;
  subtitle: string;
  rangeLabel: string;
  tiles: StatsCardTile[];
  section: { title: string; rows: StatsCardRow[] } | null;
  logoUrl?: string | null;
  logos?: string[];
  theme?: ShareTheme;
}

export const STATS_CARD_LIMIT = 5;

const CARD_LAYOUTS: Record<
  StatsCardLayout,
  {
    width: number;
    height: number;
    pad: number;
    titleFont: number;
    subFont: number;
    tileTop: number;
    tileHeight: number;
    tileFont: number;
    tileLabelFont: number;
    sectionTitleFont: number;
    rowTop: number;
    rowHeight: number;
    rowFont: number;
    rowLabelFont: number;
    footerFont: number;
    markSize: number;
  }
> = {
  landscape: {
    width: 1200,
    height: 630,
    pad: 56,
    titleFont: 42,
    subFont: 20,
    tileTop: 150,
    tileHeight: 104,
    tileFont: 36,
    tileLabelFont: 16,
    sectionTitleFont: 15,
    rowTop: 296,
    rowHeight: 34,
    rowFont: 16,
    rowLabelFont: 16,
    footerFont: 20,
    markSize: 40,
  },
  square: {
    width: 1080,
    height: 1080,
    pad: 64,
    titleFont: 46,
    subFont: 22,
    tileTop: 220,
    tileHeight: 132,
    tileFont: 44,
    tileLabelFont: 18,
    sectionTitleFont: 16,
    rowTop: 428,
    rowHeight: 52,
    rowFont: 18,
    rowLabelFont: 18,
    footerFont: 22,
    markSize: 48,
  },
  portrait: {
    width: 1080,
    height: 1350,
    pad: 64,
    titleFont: 48,
    subFont: 23,
    tileTop: 260,
    tileHeight: 150,
    tileFont: 50,
    tileLabelFont: 20,
    sectionTitleFont: 17,
    rowTop: 500,
    rowHeight: 62,
    rowFont: 20,
    rowLabelFont: 20,
    footerFont: 24,
    markSize: 48,
  },
};

export const downloadBlob = (blob: Blob, fileName: string): void => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
};

export const downloadText = (content: string, fileName: string, mime: string): void =>
  downloadBlob(new Blob([content], { type: mime }), fileName);

export const safeFileName = (value: string): string =>
  value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'stats';

export const blobToBase64 = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const data = String(reader.result);
      resolve(data.slice(data.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('Could not encode the file'));
    reader.readAsDataURL(blob);
  });

const fitText = (context: CanvasRenderingContext2D, text: string, maxWidth: number): string => {
  if (context.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && context.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
};

const loadImage = (url: string): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = url;
  });

const drawGhostLogo = (context: CanvasRenderingContext2D, logo: HTMLImageElement, card: StatsCardLayout): void => {
  const layout = CARD_LAYOUTS[card];
  const size = Math.min(layout.width, layout.height) * 0.9;
  const x = (layout.width - size) / 2;
  const y = (layout.height - size) / 2;
  context.save();
  context.globalAlpha = 0.05;
  context.filter = 'blur(2px)';
  context.drawImage(logo, x, y, size, size);
  context.restore();
};

const drawLogoBadge = (
  context: CanvasRenderingContext2D,
  logo: HTMLImageElement,
  x: number,
  y: number,
  size: number,
  fill: string,
  stroke: string,
): void => {
  const inset = size * 0.1;
  context.save();
  context.fillStyle = fill;
  context.fillRect(x, y, size, size);
  context.strokeStyle = stroke;
  context.lineWidth = 1;
  context.strokeRect(x, y, size, size);
  const inner = size - inset * 2;
  const scale = Math.min(inner / (logo.naturalWidth || inner), inner / (logo.naturalHeight || inner));
  const width = (logo.naturalWidth || inner) * scale;
  const height = (logo.naturalHeight || inner) * scale;
  context.drawImage(logo, x + (size - width) / 2, y + (size - height) / 2, width, height);
  context.restore();
};

const drawMark = (context: CanvasRenderingContext2D, x: number, y: number, size: number, color: string): void => {
  const path = new Path2D(GITMOIRE_PATH);
  context.save();
  context.translate(x, y);
  context.scale(size / 512, size / 512);
  context.fillStyle = color;
  context.fill(path, 'evenodd');
  context.restore();
};

export const renderStatsCard = (
  card: StatsCard,
  layoutId: StatsCardLayout,
): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const layout = CARD_LAYOUTS[layoutId];
    const canvas = document.createElement('canvas');
    canvas.width = layout.width;
    canvas.height = layout.height;
    const context = canvas.getContext('2d');
    if (!context) {
      reject(new Error('Canvas is not available'));
      return;
    }
    const themedAccent = themeAccents(card.theme)?.accent;
    const { background, surface, border, foreground, muted, primary: appPrimary, mono } = readThemeTokens(card.theme, (style) => {
      const color = (name: string, fallback: string) => {
        const raw = style.getPropertyValue(name).trim();
        return raw ? `hsl(${raw})` : fallback;
      };
      return {
        background: color('--background', 'black'),
        surface: color('--surface-raised', 'dimgray'),
        border: color('--border', 'gray'),
        foreground: color('--foreground', 'white'),
        muted: color('--muted-foreground', 'silver'),
        primary: color('--primary', 'blueviolet'),
        mono: style.getPropertyValue('--font-mono').trim() || 'monospace',
      };
    });
    const primary = themedAccent ? `hsl(${themedAccent})` : appPrimary;
    const prepare = (async () => {
      context.fillStyle = background;
      context.fillRect(0, 0, layout.width, layout.height);
      const logo = card.logoUrl ? await loadImage(card.logoUrl) : null;
      if (logo) drawGhostLogo(context, logo, layoutId);
      context.fillStyle = primary;
      context.fillRect(0, 0, 8, layout.height);
      context.textBaseline = 'alphabetic';
      context.fillStyle = foreground;
      context.font = `700 ${layout.titleFont}px ${mono}`;
      context.fillText(fitText(context, card.title, layout.width - layout.pad * 2 - 160), layout.pad, layout.pad + 28);
      context.fillStyle = muted;
      context.font = `400 ${layout.subFont}px ${mono}`;
      context.fillText(
        fitText(context, card.subtitle, layout.width - layout.pad * 2 - 160),
        layout.pad,
        layout.pad + 28 + layout.subFont + 12,
      );
      if (logo) drawLogoBadge(context, logo, layout.width - layout.pad - layout.markSize * 2, layout.pad - 6, layout.markSize * 2, surface, border);
      const strip = (await Promise.all((card.logos ?? []).slice(0, 3).map(loadImage))).filter((image): image is HTMLImageElement => image !== null);
      const stripSize = layout.markSize * 1.5;
      strip.forEach((image, i) => drawLogoBadge(context, image, layout.width - layout.pad - (i + 1) * stripSize - i * 10, layout.pad - 4, stripSize, surface, border));
      const rowLogos = await Promise.all((card.section?.rows ?? []).slice(0, STATS_CARD_LIMIT).map((row) => (row.logoUrl ? loadImage(row.logoUrl) : Promise.resolve(null))));
      const tiles = card.tiles.slice(0, STATS_CARD_LIMIT);
      const gap = 20;
      const columns = Math.max(1, layoutId === 'landscape' ? tiles.length : Math.min(tiles.length, 2));
      const tileRows = Math.ceil(tiles.length / columns);
      const tileWidth = (layout.width - layout.pad * 2 - gap * (columns - 1)) / columns;
      tiles.forEach((tile, index) => {
        const x = layout.pad + (index % columns) * (tileWidth + gap);
        const y = layout.tileTop + Math.floor(index / columns) * (layout.tileHeight + gap);
        context.fillStyle = surface;
        context.fillRect(x, y, tileWidth, layout.tileHeight);
        context.strokeStyle = border;
        context.lineWidth = 1;
        context.strokeRect(x, y, tileWidth, layout.tileHeight);
        context.fillStyle = foreground;
        context.font = `700 ${layout.tileFont}px ${mono}`;
        context.fillText(fitText(context, tile.value, tileWidth - 36), x + 18, y + layout.tileHeight * 0.58);
        context.fillStyle = muted;
        context.font = `400 ${layout.tileLabelFont}px ${mono}`;
        const labelFont = Math.max(12, Math.min(layout.tileLabelFont, layout.tileLabelFont * (tileWidth - 38) / Math.max(1, context.measureText(tile.label).width)));
        context.font = `400 ${labelFont}px ${mono}`;
        context.fillText(fitText(context, tile.label, tileWidth - 36), x + 18, y + layout.tileHeight - 18);
      });
      if (card.section && card.section.rows.length > 0) {
        const rows = card.section.rows.slice(0, STATS_CARD_LIMIT);
        const rowTop = Math.max(layout.rowTop, layout.tileTop + tileRows * (layout.tileHeight + gap) + 32);
        context.fillStyle = muted;
        context.font = `600 ${layout.sectionTitleFont}px ${mono}`;
        context.fillText(card.section.title.toUpperCase(), layout.pad, rowTop - 14);
        const max = Math.max(1, ...rows.map((row) => row.value));
        const rowBarX = layout.pad + layout.width * 0.28;
        const rowBarWidth = layout.width - rowBarX - layout.pad - 140;
        rows.forEach((row, index) => {
          const y = rowTop + index * layout.rowHeight;
          context.fillStyle = foreground;
          context.font = `400 ${layout.rowFont}px ${mono}`;
          const rowLogo = rowLogos[index];
          const labelX = rowLogo ? layout.pad + layout.rowFont + 18 : layout.pad;
          if (rowLogo) drawLogoBadge(context, rowLogo, layout.pad, y + layout.rowHeight / 2 - (layout.rowFont + 8) / 2, layout.rowFont + 8, surface, border);
          context.fillText(fitText(context, row.label, layout.width * 0.28 - 20 - (labelX - layout.pad)), labelX, y + layout.rowHeight / 2 + 5);
          context.fillStyle = surface;
          context.fillRect(rowBarX, y + layout.rowHeight / 2 - 5, rowBarWidth, 10);
          context.fillStyle = primary;
          context.fillRect(rowBarX, y + layout.rowHeight / 2 - 5, Math.max(4, (row.value / max) * rowBarWidth), 10);
          context.fillStyle = muted;
          context.font = `400 ${layout.rowLabelFont}px ${mono}`;
          context.textAlign = 'right';
          context.fillText(fitText(context, row.text, 130), layout.width - layout.pad, y + layout.rowHeight / 2 + 5);
          context.textAlign = 'left';
        });
      }
      const footerY = layout.height - layout.pad + 6;
      const brand = 'gitmoire.dev';
      const brandGap = 16;
      context.font = `600 ${layout.footerFont}px ${mono}`;
      const brandWidth = layout.markSize + brandGap + context.measureText(brand).width;
      const brandX = layout.width - layout.pad - brandWidth;
      context.textBaseline = 'middle';
      context.fillStyle = muted;
      context.font = `400 ${layout.footerFont}px ${mono}`;
      context.fillText(
        fitText(context, `${card.rangeLabel} · ${new Date().toLocaleDateString()}`, brandX - layout.pad - 32),
        layout.pad,
        footerY,
      );
      context.font = `600 ${layout.footerFont}px ${mono}`;
      context.fillStyle = foreground;
      context.fillText(brand, brandX + layout.markSize + brandGap, footerY);
      drawMark(
        context,
        brandX,
        footerY - layout.markSize / 2,
        layout.markSize,
        primary,
      );
      return new Promise<Blob>((done) =>
        canvas.toBlob((blob) => (blob ? done(blob) : reject(new Error('Could not encode the PNG'))), 'image/png'),
      );
    })();
    prepare.then(resolve, reject);
  });
