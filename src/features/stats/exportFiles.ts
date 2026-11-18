export interface StatsCard {
  title: string;
  subtitle: string;
  tiles: { label: string; value: string }[];
  bars: { label: string; value: number }[];
}

const CARD_WIDTH = 1200;
const CARD_HEIGHT = 630;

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

const token = (name: string, fallback: string): string => {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return raw ? `hsl(${raw})` : fallback;
};

const fitText = (context: CanvasRenderingContext2D, text: string, maxWidth: number): string => {
  if (context.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && context.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
};

export const renderStatsCard = (card: StatsCard): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const canvas = document.createElement('canvas');
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    const context = canvas.getContext('2d');
    if (!context) {
      reject(new Error('Canvas is not available'));
      return;
    }
    const background = token('--background', 'black');
    const surface = token('--surface-raised', 'gray');
    const foreground = token('--foreground', 'white');
    const muted = token('--muted-foreground', 'gray');
    const primary = token('--primary', 'purple');
    const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-mono').trim() || 'monospace';
    context.fillStyle = background;
    context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
    context.fillStyle = primary;
    context.fillRect(0, 0, 8, CARD_HEIGHT);
    context.textBaseline = 'alphabetic';
    context.fillStyle = foreground;
    context.font = `700 44px ${mono}`;
    context.fillText(fitText(context, card.title, CARD_WIDTH - 120), 56, 84);
    context.fillStyle = muted;
    context.font = `400 22px ${mono}`;
    context.fillText(fitText(context, card.subtitle, CARD_WIDTH - 120), 56, 124);
    const tileWidth = (CARD_WIDTH - 112 - 24 * (Math.max(card.tiles.length, 1) - 1)) / Math.max(card.tiles.length, 1);
    card.tiles.forEach((tile, index) => {
      const x = 56 + index * (tileWidth + 24);
      context.fillStyle = surface;
      context.fillRect(x, 160, tileWidth, 120);
      context.fillStyle = foreground;
      context.font = `700 40px ${mono}`;
      context.fillText(fitText(context, tile.value, tileWidth - 32), x + 16, 220);
      context.fillStyle = muted;
      context.font = `400 18px ${mono}`;
      context.fillText(fitText(context, tile.label, tileWidth - 32), x + 16, 258);
    });
    const max = Math.max(1, ...card.bars.map((bar) => bar.value));
    const barArea = CARD_HEIGHT - 340;
    const barWidth = card.bars.length > 0 ? (CARD_WIDTH - 112) / card.bars.length : 0;
    card.bars.forEach((bar, index) => {
      const height = Math.max(2, (bar.value / max) * (barArea - 40));
      const x = 56 + index * barWidth;
      context.fillStyle = primary;
      context.fillRect(x + 2, 320 + (barArea - 40) - height, Math.max(2, barWidth - 4), height);
      context.fillStyle = muted;
      context.font = `400 14px ${mono}`;
      context.fillText(bar.label, x + 2, CARD_HEIGHT - 24);
    });
    context.fillStyle = muted;
    context.font = `400 16px ${mono}`;
    context.textAlign = 'right';
    context.fillText('gitmoire', CARD_WIDTH - 56, 56);
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode the PNG'))), 'image/png');
  });
