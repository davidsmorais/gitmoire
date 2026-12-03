import type { ReviewDiff, ReviewFinding } from '@darkmagicstudios/core';
import { parseUnifiedPatch, placeReviewFinding } from '@darkmagicstudios/core';
import type { ReviewSession } from './types';

function firstChangedLine(patch: string, side: 'old' | 'new'): number | null {
  const parsed = parseUnifiedPatch(patch);
  for (const file of parsed) {
    for (const hunk of file.hunks) {
      for (const line of hunk.lines) {
        const value = side === 'new' ? line.newLine : line.oldLine;
        if (value !== null && (line.kind === (side === 'new' ? 'addition' : 'deletion') || line.kind === 'context')) {
          return value;
        }
      }
    }
  }
  return null;
}

export function demoReviewFindings(diff: ReviewDiff): ReviewFinding[] {
  const text = diff.files.filter((file) => !file.binary && file.patch.trim());
  const findings: ReviewFinding[] = [];
  const presets: Array<{ severity: ReviewFinding['severity']; body: string; suggestion?: string }> = [
    {
      severity: 'issue',
      body: 'This branch assumes the response body is always present. A failed request returns an empty body, so the caller would throw on the first property read.',
    },
    {
      severity: 'warn',
      body: 'The retry loop has no backoff and no cap on attempts. A persistent outage will hammer the endpoint until the timeout fires.',
      suggestion: 'for (let attempt = 0; attempt < 3; attempt += 1) {\n  await backoff(attempt);\n}',
    },
    {
      severity: 'info',
      body: 'The new error path is not covered by a test. Add a case for a 500 response and one for a network failure.',
    },
  ];

  text.slice(0, 3).forEach((file, index) => {
    const line = firstChangedLine(file.patch, 'new');
    if (line === null) return;
    const preset = presets[index % presets.length];
    const finding: ReviewFinding = {
      id: `demo-${index}`,
      path: file.path,
      startLine: line,
      endLine: line,
      side: 'new',
      severity: preset.severity,
      body: preset.body,
      suggestion: preset.suggestion,
      status: 'draft',
    };
    finding.placement = placeReviewFinding(finding, diff.files);
    findings.push(finding);
  });

  if (text.length > 0) {
    const file = text[text.length - 1];
    const finding: ReviewFinding = {
      id: 'demo-file',
      path: file.path,
      startLine: 0,
      endLine: 0,
      side: 'new',
      severity: 'warn',
      body: 'This file now mixes transport errors with validation errors. Split them so callers can distinguish retryable failures from bad input.',
      status: 'draft',
    };
    finding.placement = placeReviewFinding(finding, diff.files);
    findings.push(finding);
  }

  return findings;
}

export function demoReviewSession(session: ReviewSession): ReviewSession {
  return { ...session, findings: demoReviewFindings(session.diff) };
}
