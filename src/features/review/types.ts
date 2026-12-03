import type {
  ReviewDiff,
  ReviewFinding,
  ReviewSeverity,
  ReviewTarget,
} from '@darkmagicstudios/core';

export interface ReviewSession {
  id: string;
  repoPath: string;
  target: ReviewTarget;
  diff: ReviewDiff;
  findings: ReviewFinding[];
  agentId: string | null;
  presetId: string;
  createdAt: number;
  updatedAt: number;
  headSha: string;
  outdated?: boolean;
  outdatedSha?: string | null;
  postedAt?: number | null;
  skippedFiles?: string[];
  error?: string | null;
}

export type ReviewRunStatus = 'running' | 'done' | 'failed' | 'cancelled';

export interface ReviewRun {
  id: string;
  sessionId: string;
  agentId: string;
  agentLabel: string;
  startedAt: number;
  status: ReviewRunStatus;
  lines: string[];
  error: string | null;
}

export interface ReviewStartPreset {
  kind: 'working' | 'branch' | 'pullRequest';
  label?: string;
  base?: string;
  pullRequest?: {
    number: number;
    url: string;
    baseBranch: string;
    sourceBranch: string;
    headSha: string;
  };
}

export interface ReviewPostOutcome {
  posted: number;
  url: string | null;
  failed: number;
  errors: string[];
}

export type SeverityFilter = 'all' | ReviewSeverity;
