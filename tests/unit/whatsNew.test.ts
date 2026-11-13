import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '@/features/editor/markdown';
import { findChangelogEntry, parseChangelog } from '@/features/updater/changelog';

const SAMPLE = `# Changelog

All notable changes are documented here.

## [Unreleased]

## [0.11.0] — 2026-10-19

### Major Features

- **Quick commits turn repeat messages into one keystroke.**

## [0.10.1] - 2026-10-18

### Enhancements

- **Reset mode picker answers to single keys.**
- Second line.
`;

describe('parseChangelog', () => {
  it('parses version sections with dates and bodies', () => {
    const entries = parseChangelog(SAMPLE);
    expect(entries).toHaveLength(2);
    expect(entries[0].version).toBe('0.11.0');
    expect(entries[0].date).toBe('2026-10-19');
    expect(entries[0].body).toContain('Quick commits');
    expect(entries[1].version).toBe('0.10.1');
    expect(entries[1].date).toBe('2026-10-18');
    expect(entries[1].body).toContain('Second line.');
  });

  it('skips the Unreleased section', () => {
    const entries = parseChangelog(SAMPLE);
    expect(entries.some((entry) => entry.version.toLowerCase() === 'unreleased')).toBe(false);
  });

  it('accepts hyphen separators as well as em dashes', () => {
    const entries = parseChangelog('## [1.2.3] - 2026-01-01\n\n- Something.\n');
    expect(entries).toHaveLength(1);
    expect(entries[0].version).toBe('1.2.3');
    expect(entries[0].date).toBe('2026-01-01');
  });

  it('returns an empty list when there are no version sections', () => {
    expect(parseChangelog('# Changelog\n\nNothing yet.\n')).toEqual([]);
  });
});

describe('changelog entry markdown preview', () => {
  it('renders lists, bold text, and links instead of raw markdown', () => {
    const entries = parseChangelog(SAMPLE);
    const html = renderMarkdown(entries[0].body);
    expect(html).not.toContain('**Quick commits**');
    expect(html).toContain('<strong');
    expect(html).toContain('<ul');
    const linked = renderMarkdown('- See [docs](https://example.com).\n');
    expect(linked).not.toContain('[docs]');
    expect(linked).toContain('data-md-link');
    expect(linked).toContain('https://example.com');
  });
});

describe('findChangelogEntry', () => {
  it('matches the running version with or without a leading v', () => {
    const entries = parseChangelog(SAMPLE);
    expect(findChangelogEntry(entries, '0.11.0')?.version).toBe('0.11.0');
    expect(findChangelogEntry(entries, 'v0.10.1')?.version).toBe('0.10.1');
  });

  it('returns null for unknown or blank versions', () => {
    const entries = parseChangelog(SAMPLE);
    expect(findChangelogEntry(entries, '9.9.9')).toBeNull();
    expect(findChangelogEntry(entries, null)).toBeNull();
    expect(findChangelogEntry(entries, '')).toBeNull();
  });
});
