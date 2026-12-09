import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contributor } from '@darkmagicstudios/core';
import { authorsQuery, buildAuthorOptions, subjectOf, toggleAuthorOption, useAuthorFilter } from '@/features/stats/authorFilterStore';
import { loadAvatarMap, loadIdentityImage, resetIdentityImageCache } from '@/features/stats/identityImages';

const person = (name: string, email: string, commits: number): Contributor => ({ name, email, commits, additions: 0, deletions: 0, first: 0, last: 0 });

describe('author filter store', () => {
  beforeEach(() => useAuthorFilter.setState({ byRepo: {} }));

  it('keys selections by repo path and normalizes emails', () => {
    useAuthorFilter.getState().setAuthors('/a', [' Ana@X.io ', 'ana@x.io']);
    useAuthorFilter.getState().setAuthors('/b', ['bo@x.io']);
    expect(useAuthorFilter.getState().byRepo).toEqual({ '/a': ['ana@x.io'], '/b': ['bo@x.io'] });
    useAuthorFilter.getState().clear('/a');
    expect(useAuthorFilter.getState().byRepo).toEqual({ '/b': ['bo@x.io'] });
  });

  it('merges aliased contributors and toggles by option', () => {
    const options = buildAuthorOptions([person('Ana', 'ana@x.io', 5), person('Ana W', 'ana@old.io', 3), person('Bo', 'bo@x.io', 4)], ['ana@old.io', 'ana@x.io']);
    expect(options.map((option) => [option.name, option.commits])).toEqual([['Ana', 8], ['Bo', 4]]);
    const [ana] = options;
    const on = toggleAuthorOption([], ana);
    expect(on.sort()).toEqual(['ana@old.io', 'ana@x.io']);
    expect(toggleAuthorOption(on, ana)).toEqual([]);
  });

  it('maps selection to query and subject', () => {
    expect(authorsQuery([])).toBeNull();
    expect(authorsQuery(['a@x.io'])).toEqual(['a@x.io']);
    const all = [person('Ana', 'ana@x.io', 5), person('Bo', 'bo@x.io', 4)];
    expect(subjectOf(['ana@x.io'], all)).toEqual({ name: 'Ana', email: 'ana@x.io' });
    expect(subjectOf(['ana@x.io', 'bo@x.io'], all)).toBeNull();
    expect(subjectOf([], all)).toBeNull();
  });
});

describe('identity images', () => {
  class FakeImage {
    crossOrigin = '';
    naturalWidth = 10;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set src(url: string) {
      const fail = url.startsWith('https://');
      setTimeout(() => (fail ? this.onerror?.() : this.onload?.()), 0);
    }
  }

  beforeEach(() => {
    resetIdentityImageCache();
    vi.stubGlobal('Image', FakeImage);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('falls back to the wizard when the photo fails', async () => {
    const image = (await loadIdentityImage('ana@x.io', 'Ana')) as unknown as FakeImage;
    expect(image.crossOrigin).toBe('');
  });

  it('prefers a photo that loads and requests it anonymously', async () => {
    class PhotoImage extends FakeImage {
      set src(url: string) {
        setTimeout(() => this.onload?.(), 0);
        void url;
      }
    }
    vi.stubGlobal('Image', PhotoImage);
    const image = (await loadIdentityImage('bo@x.io', 'Bo')) as unknown as FakeImage;
    expect(image.crossOrigin).toBe('anonymous');
  });

  it('builds a lowercased avatar map and caches per email', async () => {
    const map = await loadAvatarMap([{ email: 'Ana@X.io' }, { email: 'ana@x.io' }, { email: '' }]);
    expect(Object.keys(map)).toEqual(['ana@x.io']);
    expect(await loadIdentityImage('ANA@x.io', 'Ana')).toBe(map['ana@x.io']);
  });
});
