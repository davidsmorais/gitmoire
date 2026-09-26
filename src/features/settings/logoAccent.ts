export const DECODE_TIMEOUT_MS = 4000;
const MAX_EDGE = 48;
const HUE_BINS = 12;
const BIN_WIDTH = 360 / HUE_BINS;
const ALPHA_FLOOR = 200;
const SATURATION_FLOOR = 0.18;
const LIGHTNESS_FLOOR = 0.08;
const LIGHTNESS_CEILING = 0.92;
const SATURATION_MIN = 0.55;
const SATURATION_MAX = 0.85;
export const ACCENT_CACHE_LIMIT = 24;
const DATA_URL_PREFIX = 'data:image/';

export type AccentBase = 'dark' | 'light';

export interface Hsl {
  h: number;
  s: number;
  l: number;
}

interface ClampRange {
  lMin: number;
  lMax: number;
}

const LIGHTNESS_CLAMPS: Record<AccentBase, ClampRange> = {
  dark: { lMin: 0.45, lMax: 0.62 },
  light: { lMin: 0.34, lMax: 0.46 },
};

type DecodedImage = CanvasImageSource & { width: number; height: number };

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function rgbToHsl(r: number, g: number, b: number): Hsl {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === red) h = (green - blue) / d + (green < blue ? 6 : 0);
  else if (max === green) h = (blue - red) / d + 2;
  else h = (red - green) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const channel = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

export function pickAccentFromPixels(pixels: ArrayLike<number>, base: AccentBase): string | null {
  const scores = new Array<number>(HUE_BINS).fill(0);
  const saturation = new Array<number>(HUE_BINS).fill(0);
  const lightness = new Array<number>(HUE_BINS).fill(0);
  const counts = new Array<number>(HUE_BINS).fill(0);

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < ALPHA_FLOOR) continue;
    const { h, s, l } = rgbToHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (l < LIGHTNESS_FLOOR || l > LIGHTNESS_CEILING) continue;
    if (s < SATURATION_FLOOR) continue;
    const bin = Math.min(HUE_BINS - 1, Math.floor(h / BIN_WIDTH));
    scores[bin] += s;
    saturation[bin] += s;
    lightness[bin] += l;
    counts[bin] += 1;
  }

  let best = -1;
  let bestScore = 0;
  for (let bin = 0; bin < HUE_BINS; bin += 1) {
    if (counts[bin] > 0 && scores[bin] > bestScore) {
      bestScore = scores[bin];
      best = bin;
    }
  }
  if (best < 0) return null;

  const range = LIGHTNESS_CLAMPS[base];
  const s = clamp(saturation[best] / counts[best], SATURATION_MIN, SATURATION_MAX);
  const l = clamp(lightness[best] / counts[best], range.lMin, range.lMax);
  const hue = best * BIN_WIDTH + BIN_WIDTH / 2;
  return hslToHex(hue, s, l);
}

export function pickPaletteFromPixels(
  pixels: ArrayLike<number>,
  base: AccentBase,
  count = 6,
): string[] {
  const scores = new Array<number>(HUE_BINS).fill(0);
  const saturation = new Array<number>(HUE_BINS).fill(0);
  const lightness = new Array<number>(HUE_BINS).fill(0);
  const counts = new Array<number>(HUE_BINS).fill(0);

  for (let i = 0; i + 3 < pixels.length; i += 4) {
    if (pixels[i + 3] < ALPHA_FLOOR) continue;
    const { h, s, l } = rgbToHsl(pixels[i], pixels[i + 1], pixels[i + 2]);
    if (l < LIGHTNESS_FLOOR || l > LIGHTNESS_CEILING) continue;
    if (s < SATURATION_FLOOR) continue;
    const bin = Math.min(HUE_BINS - 1, Math.floor(h / BIN_WIDTH));
    scores[bin] += s;
    saturation[bin] += s;
    lightness[bin] += l;
    counts[bin] += 1;
  }

  const ranked = scores
    .map((score, bin) => ({ score, bin }))
    .filter(({ bin }) => counts[bin] > 0)
    .sort((a, b) => b.score - a.score);

  const range = LIGHTNESS_CLAMPS[base];
  const picked: string[] = [];
  const pickedBins: number[] = [];
  for (const { bin } of ranked) {
    if (picked.length >= count) break;
    const tooClose = pickedBins.some((other) => {
      const distance = Math.abs(other - bin);
      return Math.min(distance, HUE_BINS - distance) < 1;
    });
    if (tooClose) continue;
    const s = clamp(saturation[bin] / counts[bin], SATURATION_MIN, SATURATION_MAX);
    const l = clamp(lightness[bin] / counts[bin], range.lMin, range.lMax);
    picked.push(hslToHex(bin * BIN_WIDTH + BIN_WIDTH / 2, s, l));
    pickedBins.push(bin);
  }

  let fallbackBin = ranked.length > 0 ? ranked[0].bin : 0;
  while (picked.length < count) {
    fallbackBin = (fallbackBin + Math.floor(HUE_BINS / count)) % HUE_BINS;
    if (pickedBins.includes(fallbackBin)) {
      fallbackBin = (fallbackBin + 1) % HUE_BINS;
      if (pickedBins.includes(fallbackBin)) break;
    }
    picked.push(hslToHex(fallbackBin * BIN_WIDTH + BIN_WIDTH / 2, 0.7, (range.lMin + range.lMax) / 2));
    pickedBins.push(fallbackBin);
  }
  return picked;
}

function hashDataUrl(dataUrl: string): string {
  let hash = 2166136261;
  for (let i = 0; i < dataUrl.length; i += 1) {
    hash ^= dataUrl.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

const accentCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();
const signalKeys = new WeakMap<AbortSignal, string>();
let signalCounter = 0;

export function clearAccentCache(): void {
  accentCache.clear();
  inflight.clear();
}

function cacheGet(key: string): string | null | undefined {
  if (!accentCache.has(key)) return undefined;
  const value = accentCache.get(key) ?? null;
  accentCache.delete(key);
  accentCache.set(key, value);
  return value;
}

function cacheSet(key: string, value: string | null): void {
  if (accentCache.has(key)) accentCache.delete(key);
  accentCache.set(key, value);
  while (accentCache.size > ACCENT_CACHE_LIMIT) {
    const oldest = accentCache.keys().next().value;
    if (oldest === undefined) break;
    accentCache.delete(oldest);
  }
}

function inflightKey(key: string, signal?: AbortSignal): string {
  if (!signal) return `${key}|shared`;
  let token = signalKeys.get(signal);
  if (!token) {
    signalCounter += 1;
    token = `signal-${signalCounter}`;
    signalKeys.set(signal, token);
  }
  return `${key}|${token}`;
}

function decodeWithImage(dataUrl: string, signal?: AbortSignal): Promise<DecodedImage> {
  return new Promise((resolve, reject) => {
    if (typeof Image === 'undefined') {
      reject(new Error('image decoding unavailable'));
      return;
    }
    const image = new Image();
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      finish();
      reject(new Error('image decode aborted'));
    };
    const finish = () => {
      if (timer !== undefined) clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      image.onload = null;
      image.onerror = null;
    };
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort);
    timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      finish();
      reject(new Error('image decode timed out'));
    }, DECODE_TIMEOUT_MS);
    image.onload = () => {
      if (settled) return;
      settled = true;
      finish();
      resolve(image);
    };
    image.onerror = () => {
      if (settled) return;
      settled = true;
      finish();
      reject(new Error('image decode failed'));
    };
    image.src = dataUrl;
  });
}

async function decodeWithBitmap(
  dataUrl: string,
  signal?: AbortSignal,
): Promise<DecodedImage> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, DECODE_TIMEOUT_MS);
  let removeRaceListener: (() => void) | undefined;
  try {
    const response = await fetch(dataUrl, { signal: controller.signal });
    const blob = await response.blob();
    if (controller.signal.aborted) throw new Error('bitmap decode aborted');
    const raced = new Promise<never>((_, reject) => {
      const onRaceAbort = () => reject(new Error('bitmap decode aborted'));
      if (controller.signal.aborted) {
        onRaceAbort();
        return;
      }
      controller.signal.addEventListener('abort', onRaceAbort, { once: true });
      removeRaceListener = () => controller.signal.removeEventListener('abort', onRaceAbort);
    });
    const bitmap = createImageBitmap(blob).then((image) => {
      if (controller.signal.aborted) image.close();
      return image;
    });
    return await Promise.race([bitmap, raced]);
  } finally {
    removeRaceListener?.();
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function decode(dataUrl: string, signal?: AbortSignal): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
    try {
      return await decodeWithBitmap(dataUrl, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return decodeWithImage(dataUrl, signal);
}

function createCanvas(width: number, height: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(width, height);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

async function readPixels(
  dataUrl: string,
  signal?: AbortSignal,
): Promise<Uint8ClampedArray | null> {
  const image = await decode(dataUrl, signal);
  const closable = typeof (image as { close?: unknown }).close === 'function';
  try {
    const longest = Math.max(image.width, image.height);
    if (!longest) return null;
    const scale = Math.min(1, MAX_EDGE / longest);
    const width = Math.max(1, Math.round(image.width * scale));
    const height = Math.max(1, Math.round(image.height * scale));
    const canvas = createCanvas(width, height);
    const context = (canvas as HTMLCanvasElement).getContext('2d');
    if (!context) return null;
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height).data;
  } finally {
    if (closable) (image as ImageBitmap).close();
  }
}

export async function extractAccentFromImage(
  dataUrl: string,
  base: AccentBase,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith(DATA_URL_PREFIX)) return null;
  const key = `${hashDataUrl(dataUrl)}|${base}`;
  const cached = cacheGet(key);
  if (cached !== undefined) return cached;
  const flightKey = inflightKey(key, signal);
  const running = inflight.get(flightKey);
  if (running) return running;
  const task = (async (): Promise<string | null> => {
    let pixels: Uint8ClampedArray | null;
    try {
      pixels = await readPixels(dataUrl, signal);
    } catch {
      return null;
    }
    if (!pixels) return null;
    const hex = pickAccentFromPixels(pixels, base);
    if (!signal?.aborted) cacheSet(key, hex);
    return hex;
  })();
  inflight.set(flightKey, task);
  try {
    return await task;
  } finally {
    inflight.delete(flightKey);
  }
}

const paletteCache = new Map<string, string[]>();
const paletteInflight = new Map<string, Promise<string[] | null>>();

export function clearPaletteCache(): void {
  paletteCache.clear();
  paletteInflight.clear();
}

export async function extractPaletteFromImage(
  dataUrl: string,
  base: AccentBase,
  count = 6,
  signal?: AbortSignal,
): Promise<string[] | null> {
  if (!dataUrl || !dataUrl.startsWith(DATA_URL_PREFIX)) return null;
  const key = `${hashDataUrl(dataUrl)}|${base}|palette-${count}`;
  const cached = paletteCache.get(key);
  if (cached) return cached;
  const running = paletteInflight.get(key);
  if (running) return running;
  const task = (async (): Promise<string[] | null> => {
    let pixels: Uint8ClampedArray | null;
    try {
      pixels = await readPixels(dataUrl, signal);
    } catch {
      return null;
    }
    if (!pixels) return null;
    const palette = pickPaletteFromPixels(pixels, base, count);
    if (palette.length === 0) return null;
    if (!signal?.aborted) {
      paletteCache.set(key, palette);
      while (paletteCache.size > ACCENT_CACHE_LIMIT) {
        const oldest = paletteCache.keys().next().value;
        if (oldest === undefined) break;
        paletteCache.delete(oldest);
      }
    }
    return palette;
  })();
  paletteInflight.set(key, task);
  try {
    return await task;
  } finally {
    paletteInflight.delete(key);
  }
}
