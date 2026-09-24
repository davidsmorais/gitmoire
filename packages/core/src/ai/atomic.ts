import type { AiProvider } from './types';
import { DEFAULT_ATOMIC_STYLE, type AtomicStyle } from './style';
import type { BatchCommit, UnitRef, WorkUnitFile } from '../git/types';

const SYSTEM =
  'You are the AI assistant inside gitmoire, a Git client. Split a working copy into atomic commits. Be precise: never invent file names or changes that are not in the provided units.';

const OUTPUT_CONTRACT = [
  'Reply with JSON only — no prose and no code fences — an array of commits in the order they should be created:',
  '[{"message":"<conventional commit message>","units":[{"file":"<path>","id":<unit id>}]}]',
  'Use each unit id at most once and only ids listed below. Omit files with no units. Create at least one commit.',
].join('\n');

// Source of truth for this text is .agents/skills/atomic-commits/SKILL.md.
export const ATOMIC_COMMITS_INSTRUCTIONS = [
  'Split the uncommitted changes into atomic commits: each commit must be exactly one logical change.',
  'Possible logical changes: a single bug fix (with its tests), a single complete-but-minimal feature, a single refactor with no behaviour change, a single dependency update, or a single documentation improvement.',
  'Never mix a feature with a fix in one commit, and never put a change and its revert in the same set. Group the units by concern and prefer the smallest number of commits that still keeps each concern separate.',
  'Every unit belongs to exactly one commit.',
  'Use conventional commit format: <type>(<scope>): <imperative summary>.',
  'Types: feat, fix, chore, docs, refactor, test, style, perf, ci, build, revert. Scope is the module or file group and is encouraged.',
  'The summary is imperative, lowercase, has no trailing period, no emoji, and is at most 72 characters.',
  'Never use vague summaries such as "WIP", "fix stuff", "updates" or "misc".',
  'Keep related tests with the change they cover, and do not split a change in a way that would leave the code broken on its own.',
].join(' ');

export function atomicInstructions(style: AtomicStyle = DEFAULT_ATOMIC_STYLE): string {
  if (style.mode === 'custom' && style.instructions.trim()) return style.instructions.trim();
  return ATOMIC_COMMITS_INSTRUCTIONS;
}

function clip(text: string, max = 24_000): string {
  return text.length > max ? `${text.slice(0, max)}\n…(truncated)` : text;
}

export interface AtomicPlanContext {
  files: WorkUnitFile[];
  adjustment?: string;
}

function renderUnits(files: WorkUnitFile[]): string {
  const lines: string[] = [];
  for (const file of files) {
    lines.push(`### ${file.path} (${file.status})`);
    for (const unit of file.units) {
      lines.push(`unit ${unit.id}${unit.header ? ` ${unit.header}` : ''}`);
      const preview = unit.preview.trimEnd();
      lines.push(preview || '(no textual preview)');
    }
  }
  return lines.join('\n');
}

export function buildAtomicPrompt({ files, adjustment }: AtomicPlanContext): string {
  const body = clip(renderUnits(files));
  const note = adjustment?.trim()
    ? `\n\nAdditional instructions from the user (follow these closely):\n${clip(adjustment.trim(), 2000)}`
    : '';
  return `Here are the uncommitted changes, grouped by file. Each unit is one selectable change.\n\n${body}${note}`;
}

function extractArray(text: string): string | null {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return null;
  return text.slice(start, end + 1);
}

export function parseAtomicPlan(text: string, files: WorkUnitFile[]): BatchCommit[] {
  const known = new Map<string, Set<number>>();
  for (const file of files) known.set(file.path, new Set(file.units.map((unit) => unit.id)));
  const slice = extractArray(text);
  if (!slice) throw new Error('The AI did not return a commit plan');
  let raw: unknown;
  try {
    raw = JSON.parse(slice);
  } catch {
    throw new Error('The AI returned a commit plan that is not valid JSON');
  }
  if (!Array.isArray(raw)) throw new Error('The AI returned a commit plan that is not a list');

  const seen = new Set<string>();
  const plan: BatchCommit[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    const message = typeof record.message === 'string' ? record.message.trim() : '';
    if (!message) continue;
    const units: UnitRef[] = [];
    const candidates = Array.isArray(record.units) ? record.units : [];
    for (const candidate of candidates) {
      if (!candidate || typeof candidate !== 'object') continue;
      const unit = candidate as Record<string, unknown>;
      const file = typeof unit.file === 'string' ? unit.file : '';
      const id = typeof unit.id === 'number' ? unit.id : Number(unit.id);
      if (!file || !Number.isInteger(id)) continue;
      const ids = known.get(file);
      if (!ids || !ids.has(id)) continue;
      const key = `${file}\n${id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      units.push({ file, id });
    }
    if (units.length === 0) continue;
    plan.push({ message, units });
  }
  if (plan.length === 0) throw new Error('The AI returned no usable commits');
  return plan;
}

export function unassignedUnits(files: WorkUnitFile[], plan: BatchCommit[]): UnitRef[] {
  const assigned = new Set<string>();
  for (const commit of plan) for (const unit of commit.units) assigned.add(`${unit.file}\n${unit.id}`);
  const leftover: UnitRef[] = [];
  for (const file of files) {
    for (const unit of file.units) {
      if (!assigned.has(`${file.path}\n${unit.id}`)) leftover.push({ file: file.path, id: unit.id });
    }
  }
  return leftover;
}

export async function planAtomicCommits(
  ai: AiProvider,
  context: { files: WorkUnitFile[]; style?: AtomicStyle; adjustment?: string },
): Promise<BatchCommit[]> {
  const instructions = atomicInstructions(context.style ?? DEFAULT_ATOMIC_STYLE);
  const result = await ai.complete({
    messages: [
      { role: 'system', content: SYSTEM },
      {
        role: 'user',
        content: `${instructions}\n\n${OUTPUT_CONTRACT}\n\n${buildAtomicPrompt(context)}`,
      },
    ],
    temperature: 0.2,
  });
  return parseAtomicPlan(result.text, context.files);
}
