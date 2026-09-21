import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACCENT_CACHE_LIMIT,
  DECODE_TIMEOUT_MS,
  clearAccentCache,
  extractAccentFromImage,
  pickAccentFromPixels,
} from '@/features/settings/logoAccent';
import { hexToHslTriplet } from '@/features/settings/store';

function hslOf(hex: string): { h: number; s: number; l: number } {
  const triplet = hexToHslTriplet(hex);
  if (!triplet) throw new Error(`not a hex color: ${hex}`);
  const [h, s, l] = triplet.split(' ');
  return { h: Number(h), s: parseFloat(s), l: parseFloat(l) };
}

const BLUE = [30, 90, 220, 255];
const GREEN = [30, 180, 60, 255];

function repeat(pixel: number[], times: number): number[] {
  return Array.from({ length: times }).flatMap(() => pixel);
}

describe('pickAccentFromPixels', () => {
  it('selects the dominant hue bin by saturation weight', () => {
    const hex = pickAccentFromPixels([...repeat(BLUE, 3), ...repeat(GREEN, 2)], 'dark');
    expect(hex).not.toBeNull();
    const hsl = hslOf(hex as string);
    expect(hsl.h).toBeGreaterThanOrEqual(210);
    expect(hsl.h).toBeLessThan(240);
  });

  it('returns null for grayscale pixels', () => {
    expect(pickAccentFromPixels([120, 120, 120, 255, 200, 200, 200, 255], 'dark')).toBeNull();
  });

  it('returns null for transparent pixels', () => {
    expect(pickAccentFromPixels([30, 90, 220, 10, 30, 180, 60, 0], 'dark')).toBeNull();
  });

  it('skips near-white and near-black pixels', () => {
    expect(pickAccentFromPixels([255, 245, 235, 255], 'dark')).toBeNull();
    expect(pickAccentFromPixels([3, 3, 3, 255], 'dark')).toBeNull();
  });

  it('clamps saturation and lightness per base', () => {
    const pixel = [10, 30, 90, 255];
    const dark = hslOf(pickAccentFromPixels(pixel, 'dark') as string);
    const light = hslOf(pickAccentFromPixels(pixel, 'light') as string);
    expect(dark.s).toBeGreaterThanOrEqual(54.5);
    expect(dark.s).toBeLessThanOrEqual(85.5);
    expect(dark.l).toBeGreaterThanOrEqual(44.5);
    expect(dark.l).toBeLessThanOrEqual(62.5);
    expect(light.s).toBeGreaterThanOrEqual(54.5);
    expect(light.l).toBeGreaterThanOrEqual(33.5);
    expect(light.l).toBeLessThanOrEqual(46.5);
  });
});

describe('extractAccentFromImage', () => {
  let decodes = 0;

  beforeEach(() => {
    clearAccentCache();
    decodes = 0;
    class FakeImage {
      width = 4;
      height = 4;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        decodes += 1;
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeImage);
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray(repeat(BLUE, 4)) }),
        }),
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('extracts a hex accent from decoded pixel data', async () => {
    const hex = await extractAccentFromImage('data:image/png;base64,logo', 'dark');
    expect(hex).toMatch(/^#[0-9A-F]{6}$/);
  });

  it('caches per data url and base without re-decoding', async () => {
    const url = 'data:image/png;base64,cached';
    const first = await extractAccentFromImage(url, 'dark');
    const second = await extractAccentFromImage(url, 'dark');
    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(decodes).toBe(1);
    await extractAccentFromImage(url, 'light');
    expect(decodes).toBe(2);
  });

  it('returns null when no decoder is available', async () => {
    vi.stubGlobal('Image', undefined);
    expect(await extractAccentFromImage('data:image/png;base64,absent', 'dark')).toBeNull();
  });

  it('ignores inputs that are not image data urls', async () => {
    expect(await extractAccentFromImage('https://example.com/logo.png', 'dark')).toBeNull();
    expect(await extractAccentFromImage('', 'dark')).toBeNull();
    expect(decodes).toBe(0);
  });

  it('re-decodes for a fresh signal after an aborted in-flight extraction', async () => {
    const url = 'data:image/png;base64,retry';
    const first = new AbortController();
    const aborted = extractAccentFromImage(url, 'dark', first.signal);
    first.abort();
    const retried = extractAccentFromImage(url, 'dark', new AbortController().signal);
    await expect(aborted).resolves.toBeNull();
    await expect(retried).resolves.toMatch(/^#[0-9A-F]{6}$/);
    expect(decodes).toBe(2);
  });

  it('does not cache the result of an aborted extraction', async () => {
    const url = 'data:image/png;base64,abort-me';
    const controller = new AbortController();
    const aborted = extractAccentFromImage(url, 'dark', controller.signal);
    controller.abort();
    await expect(aborted).resolves.toBeNull();
    const before = decodes;
    await expect(extractAccentFromImage(url, 'dark')).resolves.toMatch(/^#[0-9A-F]{6}$/);
    expect(decodes).toBe(before + 1);
  });

  it('falls back to the Image decoder when the bitmap decode stalls', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      vi.stubGlobal('fetch', (_url: string, init?: { signal?: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
      );
      vi.stubGlobal('createImageBitmap', () => new Promise(() => undefined));
      const pending = extractAccentFromImage('data:image/png;base64,stalled', 'dark');
      await vi.advanceTimersByTimeAsync(DECODE_TIMEOUT_MS + 1);
      await expect(pending).resolves.toMatch(/^#[0-9A-F]{6}$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-decodes after a transient decode failure instead of caching null', async () => {
    let fail = true;
    class FlakyImage {
      width = 4;
      height = 4;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        decodes += 1;
        queueMicrotask(() => (fail ? this.onerror?.() : this.onload?.()));
      }
    }
    vi.stubGlobal('Image', FlakyImage);
    const url = 'data:image/png;base64,transient';
    await expect(extractAccentFromImage(url, 'dark')).resolves.toBeNull();
    const afterFailure = decodes;
    fail = false;
    await expect(extractAccentFromImage(url, 'dark')).resolves.toMatch(/^#[0-9A-F]{6}$/);
    expect(decodes).toBe(afterFailure + 1);
  });

  it('caches a deterministic no-color outcome instead of re-decoding', async () => {
    vi.stubGlobal('document', {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          drawImage: () => undefined,
          getImageData: () => ({ data: new Uint8ClampedArray(repeat([128, 128, 128, 255], 4)) }),
        }),
      }),
    });
    const url = 'data:image/png;base64,grayscale-cached';
    await expect(extractAccentFromImage(url, 'dark')).resolves.toBeNull();
    const afterFirst = decodes;
    await expect(extractAccentFromImage(url, 'dark')).resolves.toBeNull();
    expect(decodes).toBe(afterFirst);
  });

  it('closes a bitmap that resolves after the decode was aborted', async () => {
    let closed = 0;
    let resolveBitmap:
      | ((bitmap: { width: number; height: number; close: () => void }) => void)
      | undefined;
    vi.stubGlobal('fetch', () => Promise.resolve({ blob: () => Promise.resolve({}) }));
    vi.stubGlobal(
      'createImageBitmap',
      () =>
        new Promise<{ width: number; height: number; close: () => void }>((resolve) => {
          resolveBitmap = resolve;
        }),
    );
    const controller = new AbortController();
    const pending = extractAccentFromImage(
      'data:image/png;base64,late-bitmap',
      'dark',
      controller.signal,
    );
    for (let i = 0; i < 10 && !resolveBitmap; i += 1) await Promise.resolve();
    controller.abort();
    resolveBitmap?.({ width: 4, height: 4, close: () => (closed += 1) });
    await expect(pending).resolves.toBeNull();
    expect(closed).toBe(1);
  });

  it('bounds the accent cache and evicts the oldest entries', async () => {
    const total = ACCENT_CACHE_LIMIT + 8;
    for (let i = 0; i < total; i += 1) {
      await extractAccentFromImage(`data:image/png;base64,lru-${i}`, 'dark');
    }
    const beforeOld = decodes;
    await extractAccentFromImage('data:image/png;base64,lru-0', 'dark');
    expect(decodes).toBe(beforeOld + 1);
    const beforeNewest = decodes;
    await extractAccentFromImage(`data:image/png;base64,lru-${total - 1}`, 'dark');
    expect(decodes).toBe(beforeNewest);
  });
});
