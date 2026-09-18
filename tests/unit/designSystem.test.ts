import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  Badge,
  Icon,
  Input,
  Spinner,
  Textarea,
  Wordmark,
} from '@darkmagicstudios/design-system';

describe('Wordmark component', () => {
  it('renders git + moire lockup with primary brand accent', () => {
    const html = renderToStaticMarkup(React.createElement(Wordmark, { size: 24 }));
    expect(html).toContain('git<span class="text-primary">moire</span>');
    expect(html).toContain('font-size:24px');
  });

  it('supports custom className and sizes', () => {
    const html = renderToStaticMarkup(React.createElement(Wordmark, { size: 32, className: 'custom-mark' }));
    expect(html).toContain('custom-mark');
    expect(html).toContain('font-size:32px');
  });
});

describe('Icon component', () => {
  it('renders Lucide glyph by name with 2px stroke and specified size', () => {
    const html = renderToStaticMarkup(React.createElement(Icon, { name: 'GitBranch', size: 14 }));
    expect(html).toContain('stroke-width="2"');
    expect(html).toContain('width="14"');
    expect(html).toContain('height="14"');
  });

  it('returns null for unknown icon name', () => {
    const html = renderToStaticMarkup(React.createElement(Icon, { name: 'NonExistentIconXYZ' as any }));
    expect(html).toBe('');
  });
});

describe('Badge component variants', () => {
  it('applies head styling when head prop is true', () => {
    const html = renderToStaticMarkup(React.createElement(Badge, { head: true }, 'HEAD'));
    expect(html).toContain('bg-success');
    expect(html).toContain('border-success');
    expect(html).toContain('text-background');
    expect(html).toContain('font-semibold');
  });

  it('applies dashed border when dashed prop is true', () => {
    const html = renderToStaticMarkup(React.createElement(Badge, { dashed: true }, 'stash'));
    expect(html).toContain('border-dashed');
  });

  it('applies standard tone classes', () => {
    const neutral = renderToStaticMarkup(React.createElement(Badge, { tone: 'neutral' }, 'tag'));
    expect(neutral).toContain('bg-surface-raised');
    const primary = renderToStaticMarkup(React.createElement(Badge, { tone: 'primary' }, 'branch'));
    expect(primary).toContain('text-primary');
  });
});

describe('Input and Textarea mono prop', () => {
  it('Input applies font-mono when mono is true', () => {
    const html = renderToStaticMarkup(React.createElement(Input, { mono: true, placeholder: 'hash' }));
    expect(html).toContain('font-mono');
  });

  it('Input omits font-mono when mono is false or omitted', () => {
    const html = renderToStaticMarkup(React.createElement(Input, { placeholder: 'normal' }));
    expect(html).not.toContain('font-mono');
  });

  it('Textarea applies font-mono when mono is true', () => {
    const html = renderToStaticMarkup(React.createElement(Textarea, { mono: true }));
    expect(html).toContain('font-mono');
  });
});

describe('Spinner sizing', () => {
  it('respects size prop in style', () => {
    const html = renderToStaticMarkup(React.createElement(Spinner, { size: 20 }));
    expect(html).toContain('width:20px');
    expect(html).toContain('height:20px');
  });
});
