import { describe, expect, it } from 'vitest';
import {
  collectAuthorCandidates,
  parseCoAuthors,
  setCoAuthors,
  stripCoAuthors,
} from '@darkmagicstudios/core';

const ada = { name: 'Ada Lovelace', email: 'ada@example.com' };
const grace = { name: 'Grace Hopper', email: 'grace@example.com' };

describe('co-author trailers', () => {
  it('appends a trailer block after a blank line', () => {
    expect(setCoAuthors('why it changed', [ada, grace])).toBe(
      'why it changed\n\nCo-authored-by: Ada Lovelace <ada@example.com>\nCo-authored-by: Grace Hopper <grace@example.com>',
    );
  });

  it('writes only the trailers when the body is empty', () => {
    expect(setCoAuthors('', [ada])).toBe('Co-authored-by: Ada Lovelace <ada@example.com>');
  });

  it('replaces existing trailers instead of stacking them', () => {
    const body = 'notes\n\nCo-authored-by: Ada Lovelace <ada@example.com>';
    expect(setCoAuthors(body, [grace])).toBe('notes\n\nCo-authored-by: Grace Hopper <grace@example.com>');
    expect(setCoAuthors(body, [])).toBe('notes');
  });

  it('parses case-insensitively and de-duplicates by email', () => {
    const body = 'x\n\nco-authored-by: Ada <ADA@example.com>\nCo-Authored-By: Ada L <ada@example.com>';
    expect(parseCoAuthors(body)).toEqual([{ name: 'Ada', email: 'ADA@example.com' }]);
  });

  it('strips trailing blank lines left behind', () => {
    expect(stripCoAuthors('a\n\nCo-authored-by: Ada <ada@example.com>\n')).toBe('a');
  });
});

describe('collectAuthorCandidates', () => {
  it('ranks by commit count, skips yourself, merges case-insensitive emails', () => {
    const commits = [
      { author: ada },
      { author: { name: 'Ada L', email: 'ADA@example.com' } },
      { author: grace },
      { author: { name: 'Me', email: 'me@example.com' } },
    ];
    const list = collectAuthorCandidates(commits, { excludeEmail: 'ME@example.com' });
    expect(list.map((c) => c.email)).toEqual(['ada@example.com', 'grace@example.com']);
    expect(list[0].count).toBe(2);
  });

  it('puts recent co-authors first, even if they are not in the loaded history', () => {
    const list = collectAuthorCandidates([{ author: ada }], { recent: [grace] });
    expect(list.map((c) => c.email)).toEqual(['grace@example.com', 'ada@example.com']);
  });
});
