import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(new URL(`../../packages/design-system/src/${name}`, import.meta.url), 'utf8');

const parseHsl = (value: string): [number, number, number] => {
  const [h = 0, s = 0, l = 0] = (value.match(/[\d.]+/g) ?? []).map(Number);
  const sat = s / 100;
  const light = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(light, 1 - light);
  const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
};

const luminance = ([r, g, b]: [number, number, number]) => {
  const c = (x: number) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};

const contrast = (a: string, b: string) => {
  const x = luminance(parseHsl(a));
  const y = luminance(parseHsl(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const themes = [...(read('themes.css') + read('tokens.css')).matchAll(/^\.((?:theme-[\w-]+|dark|light))\s*\{([^}]*)\}/gm)]
  .map(([, name, body]) => ({
    name: name as string,
    tokens: Object.fromEntries(
      [...(body as string).matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], (m[2] as string).replace(/\/\*.*\*\//, '').trim()]),
    ) as Record<string, string>,
  }))
  .filter((t) => t.tokens.foreground);

const worst = (tokens: Record<string, string>, fg: string) =>
  Math.min(...['background', 'surface', 'surface-raised'].map((bg) => contrast(tokens[fg] as string, tokens[bg] as string)));

describe('theme text contrast', () => {
  it('finds every theme', () => {
    expect(themes.length).toBeGreaterThanOrEqual(17);
  });

  it.each(themes.map((t) => [t.name, t] as const))('%s keeps body, secondary and faint text readable', (_name, theme) => {
    expect(worst(theme.tokens, 'foreground')).toBeGreaterThanOrEqual(4.5);
    expect(worst(theme.tokens, 'muted-foreground')).toBeGreaterThanOrEqual(4.5);
    expect(worst(theme.tokens, 'faint-foreground')).toBeGreaterThanOrEqual(3);
  });
});
