import { describe, expect, it } from 'vitest';
import {
  QUICK_COMMIT_BUILTINS,
  extractQuickCommitFields,
  fillQuickCommit,
  fillQuickCommitTemplate,
  hasQuickCommitFields,
} from '@darkmagicstudios/core';
import { sanitizeQuickCommitFieldHistory } from '@/features/settings/store';

describe('extractQuickCommitFields', () => {
  it('returns unique fields in order of appearance across summary and body', () => {
    expect(extractQuickCommitFields('Fix {{ticket}} now', 'See {{ticket}} and {{author}}')).toEqual([
      'ticket',
      'author',
    ]);
  });

  it('normalizes casing and spacing', () => {
    expect(extractQuickCommitFields('Fix {{ Ticket }} and {{TICKET}}', '')).toEqual(['ticket']);
  });

  it('ignores empty and malformed tokens', () => {
    expect(extractQuickCommitFields('Fix {{}} and {{ }} and {{bad!', '')).toEqual([]);
  });

  it('returns an empty list when no fields exist', () => {
    expect(extractQuickCommitFields('Plain summary', 'Plain body')).toEqual([]);
  });
});

describe('hasQuickCommitFields', () => {
  it('detects fields in either summary or body', () => {
    expect(hasQuickCommitFields('Fix {{ticket}}', '')).toBe(true);
    expect(hasQuickCommitFields('', 'By {{author}}')).toBe(true);
    expect(hasQuickCommitFields('Plain', 'Plain')).toBe(false);
  });
});

describe('fillQuickCommitTemplate', () => {
  it('substitutes values case-insensitively', () => {
    expect(fillQuickCommitTemplate('Fix {{TICKET}}', { ticket: 'ABC-1' })).toBe('Fix ABC-1');
  });

  it('treats unknown fields as empty', () => {
    expect(fillQuickCommitTemplate('Fix {{ticket}}', {})).toBe('Fix');
  });

  it('drops empty bracket groups', () => {
    expect(fillQuickCommitTemplate('[{{ticket}}] feat', {})).toBe('feat');
    expect(fillQuickCommitTemplate('({{scope}}) fix', { scope: '' })).toBe('fix');
    expect(fillQuickCommitTemplate('Fix {{ticket}}!', { ticket: 'A' })).toBe('Fix A!');
  });

  it('fills both summary and body', () => {
    expect(fillQuickCommit('Fix {{ticket}}', 'By {{author}}', { ticket: 'T-1', author: 'Ada' })).toEqual({
      summary: 'Fix T-1',
      body: 'By Ada',
    });
  });
});

describe('quick commit builtins', () => {
  it('advertises branch, author and date', () => {
    expect([...QUICK_COMMIT_BUILTINS]).toEqual(['branch', 'author', 'date']);
  });
});

describe('sanitizeQuickCommitFieldHistory', () => {
  it('returns an empty map for non-object input', () => {
    expect(sanitizeQuickCommitFieldHistory(null)).toEqual({});
    expect(sanitizeQuickCommitFieldHistory([])).toEqual({});
  });

  it('trims values and drops blanks', () => {
    expect(sanitizeQuickCommitFieldHistory({ Ticket: ['  A-1  ', '', '  '] })).toEqual({
      ticket: ['A-1'],
    });
  });

  it('caps entries per field', () => {
    const result = sanitizeQuickCommitFieldHistory({
      ticket: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    });
    expect(result.ticket).toHaveLength(5);
  });
});
