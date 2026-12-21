import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ShortcutLabel } from '@/components/ShortcutLabel';

const UNDERLINE_OPEN = '<u class="underline decoration-primary underline-offset-2">';

type LabelProps = {
  text: string;
  shortcutKey?: string;
  shortcutIndex?: number;
  className?: string;
};

function markup(props: LabelProps): string {
  return renderToStaticMarkup(React.createElement(ShortcutLabel, props));
}

function stripTags(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

function spanClass(html: string): string {
  const match = html.match(/^<span class="([^"]*)"/);
  if (!match) throw new Error(`expected a classed span, got: ${html}`);
  return match[1];
}

describe('ShortcutLabel index fallback (pilot contract)', () => {
  it('underlines the first letter of Fetch at index 0', () => {
    const html = markup({ text: 'Fetch', shortcutIndex: 0 });
    expect(html).toContain(`${UNDERLINE_OPEN}F</u>`);
    expect(html).toContain('etch');
    expect(stripTags(html)).toBe('Fetch');
  });

  it('underlines index 3 of Pull rendering Pu(l)l', () => {
    const html = markup({ text: 'Pull', shortcutIndex: 3 });
    expect(html).toContain(`Pul${UNDERLINE_OPEN}l</u>`);
    expect(stripTags(html)).toBe('Pull');
  });

  it('underlines the first letter of Push at index 0', () => {
    const html = markup({ text: 'Push', shortcutIndex: 0 });
    expect(html).toContain(`${UNDERLINE_OPEN}P</u>`);
    expect(stripTags(html)).toBe('Push');
  });

  it('renders exactly one underline element for a valid index', () => {
    const html = markup({ text: 'Fetch', shortcutIndex: 0 });
    expect(html.match(/<u /g)?.length ?? 0).toBe(1);
  });
});

describe('ShortcutLabel shortcutKey resolution', () => {
  it('resolves a lowercase key against an uppercase label', () => {
    const html = markup({ text: 'Fetch', shortcutKey: 'f' });
    expect(html).toContain(`${UNDERLINE_OPEN}F</u>`);
    expect(stripTags(html)).toBe('Fetch');
  });

  it('resolves an uppercase key against a lowercase label', () => {
    const html = markup({ text: 'Pull', shortcutKey: 'L' });
    expect(html).toContain(`Pul${UNDERLINE_OPEN}l</u>`);
    expect(stripTags(html)).toBe('Pull');
  });

  it('uses the last occurrence of a repeated letter', () => {
    const html = markup({ text: 'Banana', shortcutKey: 'a' });
    expect(html).toContain(`Banan${UNDERLINE_OPEN}a</u>`);
    expect(html.match(/<u /g)?.length ?? 0).toBe(1);
    expect(stripTags(html)).toBe('Banana');
  });

  it('prefers shortcutKey over shortcutIndex', () => {
    const html = markup({ text: 'Fetch', shortcutKey: 't', shortcutIndex: 0 });
    expect(html).toContain(`Fe${UNDERLINE_OPEN}t</u>ch`);
    expect(html).not.toContain(`${UNDERLINE_OPEN}F</u>`);
    expect(stripTags(html)).toBe('Fetch');
  });

  it('renders plain text when the key is missing even with a valid fallback index', () => {
    const html = markup({ text: 'Fetch', shortcutKey: 'z', shortcutIndex: 0 });
    expect(html).not.toContain('<u');
    expect(stripTags(html)).toBe('Fetch');
  });

  it('falls back to shortcutIndex when shortcutKey is empty', () => {
    const html = markup({ text: 'Fetch', shortcutKey: '', shortcutIndex: 0 });
    expect(html).toContain(`${UNDERLINE_OPEN}F</u>`);
    expect(stripTags(html)).toBe('Fetch');
  });

  it('renders plain text when neither key nor index is given', () => {
    const html = markup({ text: 'Fetch' });
    expect(html).not.toContain('<u');
    expect(stripTags(html)).toBe('Fetch');
  });
});

describe('ShortcutLabel out-of-range handling', () => {
  it('renders plain text with no <u> when the index equals the length', () => {
    const html = markup({ text: 'Push', shortcutIndex: 4 });
    expect(html).not.toContain('<u');
    expect(stripTags(html)).toBe('Push');
  });

  it('renders plain text with no <u> when the index exceeds the length', () => {
    const html = markup({ text: 'Push', shortcutIndex: 99 });
    expect(html).not.toContain('<u');
    expect(stripTags(html)).toBe('Push');
  });

  it('renders plain text with no <u> for a negative index', () => {
    const html = markup({ text: 'Fetch', shortcutIndex: -1 });
    expect(html).not.toContain('<u');
    expect(stripTags(html)).toBe('Fetch');
  });
});

describe('ShortcutLabel component contract', () => {
  it('sets displayName for devtools', () => {
    expect(ShortcutLabel.displayName).toBe('ShortcutLabel');
  });

  it('forwards the ref to the inner span', () => {
    const render = (ShortcutLabel as unknown as {
      render: (
        props: { text: string; shortcutIndex?: number; shortcutKey?: string; className?: string },
        ref: React.Ref<HTMLSpanElement>,
      ) => React.ReactElement;
    }).render;
    const ref = React.createRef<HTMLSpanElement>();
    const element = render({ text: 'Fetch', shortcutKey: 'f' }, ref);
    expect(element.type).toBe('span');
    expect((element as unknown as { ref: unknown }).ref).toBe(ref);
  });

  it('attaches a ref passed through createElement', () => {
    const ref = React.createRef<HTMLSpanElement>();
    const element = React.createElement(ShortcutLabel, { text: 'Push', shortcutKey: 'p', ref });
    expect((element as unknown as { ref: unknown }).ref).toBe(ref);
  });

  it('carries no baked-in truncate or min-w-0 clipping', () => {
    const classes = spanClass(markup({ text: 'Fetch', shortcutKey: 'f' })).split(' ');
    expect(classes).not.toContain('truncate');
    expect(classes).not.toContain('min-w-0');
  });

  it('merges a custom className for opt-in call-site clipping', () => {
    const classes = spanClass(
      markup({ text: 'Fetch', shortcutKey: 'f', className: 'min-w-0 truncate' }),
    ).split(' ');
    expect(classes).toContain('truncate');
    expect(classes).toContain('min-w-0');
  });
});

describe('Toolbar and palette shortcut-label call sites', () => {
  const toolbar = fs.readFileSync(path.resolve(process.cwd(), 'src/components/Toolbar.tsx'), 'utf8');
  const palette = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/CommandPalette.tsx'),
    'utf8',
  );

  it('exposes aria-keyshortcuts on the Fetch Pull and Push buttons', () => {
    expect(toolbar).toContain('aria-keyshortcuts="f"');
    expect(toolbar).toContain('aria-keyshortcuts="l"');
    expect(toolbar).toContain('aria-keyshortcuts="Control+p"');
  });

  it('uses ShortcutLabel with shortcutKey on the Fetch Pull and Push buttons', () => {
    expect(toolbar).toContain('<ShortcutLabel text="Fetch" shortcutKey="f" />');
    expect(toolbar).toContain('<ShortcutLabel text="Pull" shortcutKey="l" />');
    expect(toolbar).toContain('<ShortcutLabel text="Push" shortcutKey="p" />');
  });

  it('uses ShortcutLabel with shortcutKey on the palette Discard and Commit entries', () => {
    expect(palette).toContain('<ShortcutLabel text="Discard unstaged changes" shortcutKey="d" />');
    expect(palette).toContain('<ShortcutLabel text="Commit message" shortcutKey="c" />');
    expect(palette).toContain("keys={formatCombo('ctrl+a')}");
    expect(palette).toContain("keys={formatCombo('ctrl+p')}");
  });
});
