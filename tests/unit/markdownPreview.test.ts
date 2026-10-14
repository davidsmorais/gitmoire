import { describe, expect, it } from 'vitest';
import { isMarkdownFile, renderMarkdown } from '@/features/editor/markdown';

describe('isMarkdownFile', () => {
  it('matches markdown extensions', () => {
    expect(isMarkdownFile('README.md')).toBe(true);
    expect(isMarkdownFile('docs/guide.markdown')).toBe(true);
    expect(isMarkdownFile('notes.MD')).toBe(true);
    expect(isMarkdownFile('src/app.ts')).toBe(false);
    expect(isMarkdownFile('notes.txt')).toBe(false);
  });
});

describe('renderMarkdown', () => {
  it('renders headings, bold, and lists', () => {
    const html = renderMarkdown('# Title\n\nHello **world**\n\n- one\n- two');
    expect(html).toContain('<h1');
    expect(html).toContain('<strong');
    expect(html).toContain('<ul');
  });

  it('escapes raw html to prevent xss', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('blocks javascript urls', () => {
    const html = renderMarkdown('[click](javascript:alert(1))');
    expect(html).not.toContain('javascript:');
  });

  it('renders fenced code blocks', () => {
    const html = renderMarkdown('```ts\nconst a = 1\n```');
    expect(html).toContain('<pre');
    expect(html).toContain('const a = 1');
  });
});
