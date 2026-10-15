import { describe, expect, it } from 'vitest';
import { imageMimeFor } from '@darkmagicstudios/core';

describe('imageMimeFor', () => {
  it('maps common image extensions', () => {
    expect(imageMimeFor('logo.png')).toBe('image/png');
    expect(imageMimeFor('photo.JPG')).toBe('image/jpeg');
    expect(imageMimeFor('icon.webp')).toBe('image/webp');
    expect(imageMimeFor('diagram.svg')).toBe('image/svg+xml');
  });

  it('returns null for non-image paths', () => {
    expect(imageMimeFor('readme.md')).toBeNull();
    expect(imageMimeFor('noext')).toBeNull();
  });
});
