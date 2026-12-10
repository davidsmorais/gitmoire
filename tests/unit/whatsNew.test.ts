import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '@/features/editor/markdown';
import {
  findChangelogEntry,
  groupChangelog,
  parseChangelog,
} from '@/features/updater/changelog';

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

describe('groupChangelog', () => {
  it('nests patches under minors under majors, newest first', () => {
    const groups = groupChangelog(parseChangelog(SAMPLE));
    expect(groups.map((g) => g.major)).toEqual(['0']);
    expect(groups[0].minors.map((m) => m.minor)).toEqual(['0.11', '0.10']);
    expect(groups[0].minors[0].entries.map((e) => e.version)).toEqual(['0.11.0']);
    expect(groups[0].minors[1].entries.map((e) => e.version)).toEqual(['0.10.1']);
  });

  it('groups a major with several minors and patches', () => {
    const entries = parseChangelog(
      '## [Unreleased]\n\n' +
        '## [1.0.2] — 2026-12-09\n\n- c\n\n' +
        '## [1.0.1] — 2026-12-08\n\n- b\n\n' +
        '## [1.0.0] — 2026-12-07\n\n- a\n\n' +
        '## [0.17.1] — 2026-12-03\n\n- z\n',
    );
    const groups = groupChangelog(entries);
    expect(groups.map((g) => g.major)).toEqual(['1', '0']);
    expect(groups[0].minors.map((m) => m.minor)).toEqual(['1.0']);
    expect(groups[0].minors[0].entries.map((e) => e.version)).toEqual([
      '1.0.2',
      '1.0.1',
      '1.0.0',
    ]);
    expect(groups[1].minors[0].entries[0].version).toBe('0.17.1');
  });

  it('keeps the latest entry first across the whole tree', () => {
    const groups = groupChangelog(parseChangelog(SAMPLE));
    expect(groups[0].minors[0].entries[0].version).toBe('0.11.0');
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
