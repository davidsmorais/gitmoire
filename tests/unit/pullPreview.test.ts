import { describe, expect, it } from 'vitest';
import type { PullPreview } from '@/core/ipc';
import {
  describePullPreview,
  pullPreviewNeedsWarning,
  summarizeFiles,
} from '@/features/repository/pullPreview';

const preview = (over: Partial<PullPreview> = {}): PullPreview => ({
  branch: 'main',
  upstream: 'origin/main',
  ahead: 1,
  behind: 2,
  mode: 'merge',
  conflictFiles: [],
  dirtyFiles: [],
  ...over,
});

describe('pull preview copy', () => {
  it('stays quiet when nothing conflicts or blocks', () => {
    expect(pullPreviewNeedsWarning(preview())).toBe(false);
  });

  it('warns on conflicts and names the files', () => {
    const p = preview({ conflictFiles: ['a.txt', 'b.txt'] });
    expect(pullPreviewNeedsWarning(p)).toBe(true);
    expect(describePullPreview(p)).toContain('merge origin/main would conflict in a.txt, b.txt');
  });

  it('does not say merge for a fast-forward', () => {
    const text = describePullPreview(preview({ mode: 'fast_forward', conflictFiles: ['a.txt'] }));
    expect(text).toContain('fast-forward to origin/main');
    expect(text).not.toContain('merge');
  });

  it('explains dirty files differently for rebase', () => {
    const text = describePullPreview(preview({ mode: 'rebase', dirtyFiles: ['x.ts'] }));
    expect(text).toContain('rebase needs a clean tree');
    expect(text).toContain('x.ts');
  });

  it('caps the file list', () => {
    const files = Array.from({ length: 9 }, (_, i) => `f${i}`);
    expect(summarizeFiles(files)).toBe('f0, f1, f2, f3, f4, f5 and 3 more');
  });
});
