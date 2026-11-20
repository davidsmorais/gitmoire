import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderStatsCard, type StatsCardLayout } from '../../src/features/stats/exportFiles';

afterEach(() => vi.unstubAllGlobals());

describe('stats card layouts', () => {
  it.each(['landscape', 'square', 'portrait'] as StatsCardLayout[])('keeps overview values readable in %s', async (layout) => {
    const context = {
      font: '',
      fillRect: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn(),
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), scale: vi.fn(), fill: vi.fn(),
      measureText(text: string) { return { width: text.length * Number(this.font.match(/([\d.]+)px/)?.[1] ?? 16) * 0.6 }; },
    };
    const canvas = {
      width: 0, height: 0,
      getContext: () => context,
      toBlob: (callback: (blob: Blob) => void) => callback(new Blob(['png'], { type: 'image/png' })),
    };
    vi.stubGlobal('document', { createElement: () => canvas, documentElement: {} });
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => '' }));
    vi.stubGlobal('Path2D', class {});
    await renderStatsCard({
      title: 'A repository, wrapped', subtitle: 'Repo Wrapped', rangeLabel: 'All time',
      tiles: [{ label: 'Commits', value: '1.4k' }, { label: 'Longest streak', value: '9 days' }, { label: 'Busiest day', value: '2024-11-12' }, { label: 'Busiest hour · author local', value: '09:00' }],
      section: { title: 'Top languages', rows: [{ label: 'TypeScript', value: 1, text: '1 line' }] },
    }, layout);
    const labels = context.fillText.mock.calls.map(([text]) => text);
    expect(labels).toContain('2024-11-12');
    expect(labels).toContain('Busiest hour · author local');
    expect(labels).toContain('gitmoire.dev');
    expect(context.fill).toHaveBeenCalledWith(expect.anything(), 'evenodd');
    const brand = context.fillText.mock.calls.find(([text]) => text === 'gitmoire.dev');
    const [markX, markY] = context.translate.mock.calls[0];
    const markSize = context.scale.mock.calls[0][0] * 512;
    expect(markSize).toBeGreaterThanOrEqual(40);
    expect(brand?.[1]).toBe(markX + markSize + 16);
    expect(brand?.[2]).toBe(markY + markSize / 2);
    expect(markX).toBeGreaterThan(0);
    expect(markY + markSize).toBeLessThan(canvas.height);
    const tileRects = context.strokeRect.mock.calls;
    if (layout !== 'landscape') {
      expect(tileRects[0][0]).toBe(tileRects[2][0]);
      expect(tileRects[2][1]).toBeGreaterThan(tileRects[0][1] + tileRects[0][3]);
    }
    const sectionY = context.fillText.mock.calls.find(([text]) => text === 'TOP LANGUAGES')?.[2];
    expect(sectionY).toBeGreaterThan(tileRects[3][1] + tileRects[3][3]);
  });
});
