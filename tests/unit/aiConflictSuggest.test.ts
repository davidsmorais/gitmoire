import { describe, expect, it } from 'vitest';
import {
  aiCapabilities,
  type AiCompletionRequest,
  type AiProvider,
} from '@darkmagicstudios/core';

function fakeProvider(text: string, capture?: (req: AiCompletionRequest) => void): AiProvider {
  return {
    id: 'openai',
    label: 'Fake',
    async complete(request) {
      capture?.(request);
      return { text, model: 'fake', provider: 'openai' };
    },
    async ping() {
      return true;
    },
  };
}

function userPrompt(request: AiCompletionRequest): string {
  return request.messages.find((m) => m.role === 'user')?.content ?? '';
}

const CURRENT = '  const palette = useThemePalette();\n  return render(rows, { palette });';
const INCOMING = '  const colors = legacyColors();\n  return render(rows, { colors });';
const BASE = '  return render(rows);';

describe('resolveConflict', () => {
  it('returns resolved lines plus rationale split on the separator', async () => {
    const raw = `${CURRENT}\n---RATIONALE---\nKept ours because the theme palette is the current API.`;
    const suggestion = await aiCapabilities.resolveConflict(
      fakeProvider(raw),
      'src/graph.ts',
      null,
      CURRENT,
      INCOMING,
    );
    expect(suggestion.resolved).toBe(CURRENT);
    expect(suggestion.rationale).toContain('theme palette');
    expect(suggestion.confidence).toBe('high');
  });

  it('includes the diff3 base in the prompt when the parser kept one', async () => {
    let captured: AiCompletionRequest | null = null;
    await aiCapabilities.resolveConflict(
      fakeProvider(`${CURRENT}\n---RATIONALE---\nok`, (r) => (captured = r)),
      'src/graph.ts',
      BASE,
      CURRENT,
      INCOMING,
    );
    const prompt = userPrompt(captured!);
    expect(prompt).toContain('BASE (common ancestor)');
    expect(prompt).toContain(BASE);
  });

  it('omits the base section when the hunk has no common ancestor', async () => {
    let captured: AiCompletionRequest | null = null;
    await aiCapabilities.resolveConflict(
      fakeProvider(`${CURRENT}\n---RATIONALE---\nok`, (r) => (captured = r)),
      'src/graph.ts',
      null,
      CURRENT,
      INCOMING,
    );
    expect(userPrompt(captured!)).not.toContain('common ancestor');
  });

  it('rejects output that leaks conflict markers', async () => {
    await expect(
      aiCapabilities.resolveConflict(
        fakeProvider(`<<<<<<< HEAD\n${CURRENT}\n=======\n${INCOMING}\n>>>>>>> branch`),
        'src/graph.ts',
        null,
        CURRENT,
        INCOMING,
      ),
    ).rejects.toThrow(/markers/);
  });

  it('rejects a bare separator line even without open and close markers', async () => {
    await expect(
      aiCapabilities.resolveConflict(
        fakeProvider(`${CURRENT}\n=======\n${INCOMING}\n---RATIONALE---\nBoth kept.`),
        'src/graph.ts',
        null,
        CURRENT,
        INCOMING,
      ),
    ).rejects.toThrow(/markers/);
  });

  it('strips code fences instead of rejecting fenced output', async () => {
    const suggestion = await aiCapabilities.resolveConflict(
      fakeProvider(`\`\`\`ts\n${CURRENT}\n\`\`\`\n---RATIONALE---\nKept ours.`),
      'src/graph.ts',
      null,
      CURRENT,
      INCOMING,
    );
    expect(suggestion.resolved).toBe(CURRENT);
  });

  it('rejects empty resolutions', async () => {
    await expect(
      aiCapabilities.resolveConflict(fakeProvider('   \n---RATIONALE---\nNothing.'), 'src/graph.ts', null, CURRENT, INCOMING),
    ).rejects.toThrow(/empty/);
  });

  it('rejects fence-only output as empty', async () => {
    await expect(
      aiCapabilities.resolveConflict(fakeProvider('```\n```'), 'src/graph.ts', null, CURRENT, INCOMING),
    ).rejects.toThrow(/empty/);
  });

  it('marks hedged rationales as low confidence', async () => {
    const suggestion = await aiCapabilities.resolveConflict(
      fakeProvider(`${CURRENT}\n${INCOMING}\n---RATIONALE---\nI am not sure, this might work.`),
      'src/graph.ts',
      null,
      CURRENT,
      INCOMING,
    );
    expect(suggestion.confidence).toBe('low');
  });

  it('marks merged results as medium confidence', async () => {
    const suggestion = await aiCapabilities.resolveConflict(
      fakeProvider(`${CURRENT}\n${INCOMING}\n---RATIONALE---\nBoth changes apply cleanly.`),
      'src/graph.ts',
      null,
      CURRENT,
      INCOMING,
    );
    expect(suggestion.confidence).toBe('medium');
  });

  it('refuses oversized hunks before calling the provider', async () => {
    let called = false;
    const huge = 'x'.repeat(aiCapabilities.CONFLICT_SUGGEST_MAX_CHARS);
    await expect(
      aiCapabilities.resolveConflict(
        fakeProvider('never', () => (called = true)),
        'src/graph.ts',
        null,
        huge,
        INCOMING,
      ),
    ).rejects.toThrow(/too large/);
    expect(called).toBe(false);
  });

  it('skips lockfiles without calling the provider', async () => {
    let called = false;
    await expect(
      aiCapabilities.resolveConflict(
        fakeProvider('never', () => (called = true)),
        'pnpm-lock.yaml',
        null,
        CURRENT,
        INCOMING,
      ),
    ).rejects.toThrow(/skipped/);
    expect(called).toBe(false);
  });

  it('skips binary files without calling the provider', async () => {
    await expect(
      aiCapabilities.resolveConflict(fakeProvider('never'), 'assets/logo.png', null, CURRENT, INCOMING),
    ).rejects.toThrow(/binary/);
  });
});

describe('conflictSuggestSkip', () => {
  it('returns null for ordinary source files', () => {
    expect(aiCapabilities.conflictSuggestSkip('src/graph/drawGraph.ts')).toBeNull();
  });

  it('matches lockfiles by basename in any directory', () => {
    expect(aiCapabilities.conflictSuggestSkip('sub/dir/yarn.lock')).toContain('skipped');
  });

  it('matches binary extensions case-insensitively', () => {
    expect(aiCapabilities.conflictSuggestSkip('assets/Logo.PNG')).toContain('binary');
  });
});
