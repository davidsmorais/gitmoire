import { describe, expect, it } from 'vitest';
import {
  BUILTIN_REVIEW_PRESETS,
  buildReviewPrompt,
  fileDiffToPatch,
  makeReviewFile,
  parseReviewFindings,
  parseUnifiedPatch,
  placeReviewFinding,
  resolveReviewPreset,
  reviewDiffFilesFromUnifiedPatch,
  reviewPresets,
  reviewSummaryBody,
  reviewSummaryParts,
  reviewCommentBody,
  type FileDiff,
} from '@darkmagicstudios/core';

const unified = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,3 +1,4 @@
 const a = 1;
-const b = 2;
+const b = 3;
+const c = 4;
 const d = 5;
diff --git a/src/old.ts b/src/new.ts
similarity index 90%
rename from src/old.ts
rename to src/new.ts
--- a/src/old.ts
+++ b/src/new.ts
@@ -10,2 +10,2 @@
 keep
-drop
+add
`;

describe('review diff parsing', () => {
  it('parses multiple files and line numbers', () => {
    const parsed = parseUnifiedPatch(unified);
    expect(parsed).toHaveLength(2);
    expect(parsed[0].path).toBe('src/a.ts');
    expect(parsed[0].hunks[0].lines.map((line) => [line.kind, line.oldLine, line.newLine])).toEqual([
      ['context', 1, 1],
      ['deletion', 2, null],
      ['addition', null, 2],
      ['addition', null, 3],
      ['context', 3, 4],
    ]);
    expect(parsed[1].path).toBe('src/new.ts');
    expect(parsed[1].oldPath).toBe('src/old.ts');
  });

  it('parses a single-file patch without file headers', () => {
    const parsed = parseUnifiedPatch('@@ -1,1 +1,2 @@\n-old\n+new\n+more', 'src/x.ts');
    expect(parsed[0].path).toBe('src/x.ts');
    expect(parsed[0].hunks[0].lines).toHaveLength(3);
  });

  it('round-trips a FileDiff through a patch', () => {
    const diff: FileDiff = {
      path: 'src/a.ts',
      oldPath: null,
      status: 'modified',
      isBinary: false,
      isImage: false,
      oldImage: null,
      newImage: null,
      additions: 2,
      deletions: 1,
      hunks: [
        {
          header: '@@ -1,3 +1,4 @@',
          oldStart: 1,
          oldLines: 3,
          newStart: 1,
          newLines: 4,
          lines: [
            { kind: 'context', oldLineNo: 1, newLineNo: 1, content: 'const a = 1;' },
            { kind: 'deletion', oldLineNo: 2, newLineNo: null, content: 'const b = 2;' },
            { kind: 'addition', oldLineNo: null, newLineNo: 2, content: 'const b = 3;' },
            { kind: 'addition', oldLineNo: null, newLineNo: 3, content: 'const c = 4;' },
            { kind: 'context', oldLineNo: 3, newLineNo: 4, content: 'const d = 5;' },
          ],
        },
      ],
    };
    const patch = fileDiffToPatch(diff);
    const parsed = parseUnifiedPatch(patch);
    expect(parsed[0].path).toBe('src/a.ts');
    expect(parsed[0].hunks[0].lines).toHaveLength(5);
    const files = reviewDiffFilesFromUnifiedPatch(patch);
    expect(files[0].additions).toBe(2);
    expect(files[0].deletions).toBe(1);
  });

  it('counts changes and marks empty patches as binary', () => {
    const file = makeReviewFile({ path: 'src/a.ts', patch: unified.split('diff --git')[1] });
    expect(file.path).toBe('src/a.ts');
    expect(file.additions).toBeGreaterThan(0);
    expect(makeReviewFile({ path: 'x.png', patch: '' }).binary).toBe(true);
  });
});

describe('review findings', () => {
  const files = [
    makeReviewFile({
      path: 'src/a.ts',
      patch: '--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,2 +1,4 @@\n const a = 1;\n+const b = 3;\n+const c = 4;\n const d = 5;',
    }),
  ];

  it('parses fenced JSON and normalizes fields', () => {
    const raw = `Here you go:\n\`\`\`json\n[{"path":"b/src/a.ts","startLine":"2","endLine":3,"side":"new","severity":"issue","body":"Broken.","suggestion":"fixed"}]\n\`\`\``;
    const parsed = parseReviewFindings(raw, files);
    expect(parsed.error).toBeNull();
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.findings[0]).toMatchObject({
      path: 'src/a.ts',
      startLine: 2,
      endLine: 3,
      side: 'new',
      severity: 'issue',
      body: 'Broken.',
      suggestion: 'fixed',
      status: 'draft',
      placement: 'inline',
    });
  });

  it('accepts an object with a findings array', () => {
    const parsed = parseReviewFindings(
      '{"findings":[{"path":"src/a.ts","line":4,"body":"Check this.","severity":"weird"}]}',
      files,
    );
    expect(parsed.findings[0].severity).toBe('warn');
    expect(parsed.findings[0].startLine).toBe(4);
  });

  it('reports garbage output instead of throwing', () => {
    const parsed = parseReviewFindings('I could not review this.', files);
    expect(parsed.findings).toEqual([]);
    expect(parsed.error).toContain('did not return valid findings JSON');
  });

  it('ignores malformed entries and deduplicates', () => {
    const raw = JSON.stringify([
      { path: 'src/a.ts', line: 2, body: 'One' },
      { path: 'src/a.ts', line: 2, body: 'One' },
      { path: 'src/a.ts', body: '' },
      { nope: true },
    ]);
    const parsed = parseReviewFindings(raw, files);
    expect(parsed.findings).toHaveLength(1);
    expect(parsed.ignored).toBe(3);
  });

  it('places findings outside the diff at file or summary level', () => {
    expect(
      placeReviewFinding({ path: 'src/a.ts', startLine: 99, endLine: 99, side: 'new' }, files),
    ).toBe('file');
    expect(
      placeReviewFinding({ path: 'src/missing.ts', startLine: 1, endLine: 1, side: 'new' }, files),
    ).toBe('summary');
    expect(
      placeReviewFinding({ path: 'src/a.ts', startLine: 4, endLine: 4, side: 'new' }, files),
    ).toBe('inline');
  });

  it('splits inline and summary findings and builds a body', () => {
    const parsed = parseReviewFindings(
      JSON.stringify([
        { path: 'src/a.ts', line: 2, body: 'Inline.', severity: 'issue' },
        { path: 'src/a.ts', line: 99, body: 'Off diff.', severity: 'warn' },
        { path: 'src/gone.ts', line: 3, body: 'Gone.', severity: 'info' },
      ]),
      files,
    );
    const parts = reviewSummaryParts(parsed.findings);
    expect(parts.inline).toHaveLength(1);
    expect(parts.file).toHaveLength(1);
    expect(parts.summary).toHaveLength(1);
    const body = reviewSummaryBody(parsed.findings, 'Security', 'Looks close.');
    expect(body).toContain('Agent review — Security · 3 findings');
    expect(body).toContain('Looks close.');
    expect(body).toContain('src/gone.ts');
  });

  it('renders suggestions as a suggestion fence', () => {
    const parsed = parseReviewFindings(
      JSON.stringify([{ path: 'src/a.ts', line: 2, body: 'Use this.', suggestion: 'const b = 4;' }]),
      files,
    );
    expect(reviewCommentBody(parsed.findings[0])).toContain('```suggestion');
  });
});

describe('review prompt and presets', () => {
  it('ships the built-in presets and resolves custom ones', () => {
    expect(BUILTIN_REVIEW_PRESETS.map((preset) => preset.id)).toEqual([
      'general',
      'security',
      'performance',
      'no-nitpicks',
    ]);
    const custom = [{ id: 'custom', label: 'Custom', instructions: 'Careful.' }];
    expect(reviewPresets(custom).map((preset) => preset.id)).toContain('custom');
    expect(resolveReviewPreset(custom, 'missing').id).toBe('general');
    expect(resolveReviewPreset(custom, 'custom').label).toBe('Custom');
  });

  it('builds a strict JSON prompt and caps large diffs', () => {
    const big = makeReviewFile({
      path: 'src/big.ts',
      patch: `@@ -1,1 +1,2 @@\n+${'x'.repeat(31_000)}`,
    });
    const small = makeReviewFile({
      path: 'src/small.ts',
      patch: '@@ -1,1 +1,2 @@\n+small',
    });
    const result = buildReviewPrompt({
      targetLabel: 'main...feature',
      preset: resolveReviewPreset([], 'general'),
      files: [big, small],
      maxChars: 10_000,
    });
    expect(result.prompt).toContain('Return ONLY a JSON array');
    expect(result.prompt).toContain('main...feature');
    expect(result.included).toEqual(['src/small.ts']);
    expect(result.skipped).toEqual(['src/big.ts']);
    expect(result.prompt).toContain('Files skipped because the diff is too large');
  });

  it('says so when there is nothing to review', () => {
    const result = buildReviewPrompt({
      targetLabel: 'working',
      preset: resolveReviewPreset([], 'security'),
      files: [],
    });
    expect(result.prompt).toContain('No reviewable text diff');
    expect(result.included).toEqual([]);
  });
});
