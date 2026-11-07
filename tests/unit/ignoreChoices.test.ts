import { describe, expect, it } from 'vitest';
import { ignoreChoicesFor } from '@/features/commit/ignoreActions';

describe('ignoreChoicesFor', () => {
  it('offers file, extension and folder choices for nested files', () => {
    const choices = ignoreChoicesFor('build/out/app.log');
    expect(choices.map((c) => c.pattern)).toEqual(['/build/out/app.log', '*.log', '/build/out/']);
    expect(choices[2].tracks).toEqual(['build/out/']);
  });

  it('skips the folder for root files and the extension for dotfiles', () => {
    expect(ignoreChoicesFor('.env').map((c) => c.pattern)).toEqual(['/.env']);
    expect(ignoreChoicesFor('notes.txt').map((c) => c.pattern)).toEqual(['/notes.txt', '*.txt']);
  });
});
