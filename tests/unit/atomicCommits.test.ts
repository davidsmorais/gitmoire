import { describe, expect, it } from 'vitest';
import {
  ATOMIC_COMMITS_INSTRUCTIONS,
  DEFAULT_ATOMIC_STYLE,
  aiCapabilities,
  atomicInstructions,
  buildAtomicPrompt,
  parseAtomicPlan,
  unassignedUnits,
  type AiCompletionRequest,
  type AiProvider,
  type WorkUnitFile,
} from '@darkmagicstudios/core';

function files(): WorkUnitFile[] {
  return [
    {
      path: 'src/a.ts',
      status: 'modified',
      splittable: true,
      units: [
        { file: 'src/a.ts', id: 0, kind: 'hunk', header: '@@ -2,3 +2,4 @@', preview: '+fixed\n' },
        { file: 'src/a.ts', id: 1, kind: 'hunk', header: '@@ -30,3 +31,4 @@', preview: '+feature\n' },
      ],
    },
    {
      path: 'src/b.txt',
      status: 'added',
      splittable: false,
      units: [{ file: 'src/b.txt', id: 0, kind: 'whole', header: null, preview: 'hello\n' }],
    },
  ];
}

function fakeAi(reply: string, requests: AiCompletionRequest[] = []): AiProvider {
  return {
    id: 'fake',
    label: 'Fake',
    async complete(request) {
      requests.push(request);
      return { text: reply, model: 'fake', provider: 'fake' };
    },
    async ping() {
      return true;
    },
  };
}

describe('atomicInstructions', () => {
  it('falls back to the built-in skill text', () => {
    expect(atomicInstructions(DEFAULT_ATOMIC_STYLE)).toBe(ATOMIC_COMMITS_INSTRUCTIONS);
    expect(atomicInstructions({ mode: 'custom', instructions: '   ' })).toBe(ATOMIC_COMMITS_INSTRUCTIONS);
  });

  it('uses custom instructions when provided', () => {
    expect(atomicInstructions({ mode: 'custom', instructions: 'One thing per commit.' })).toBe(
      'One thing per commit.',
    );
  });
});

describe('buildAtomicPrompt', () => {
  it('lists every unit id and appends an adjustment note', () => {
    const prompt = buildAtomicPrompt({ files: files(), adjustment: 'keep the docs separate' });
    expect(prompt).toContain('### src/a.ts (modified)');
    expect(prompt).toContain('unit 0');
    expect(prompt).toContain('unit 1');
    expect(prompt).toContain('keep the docs separate');
  });
});

describe('parseAtomicPlan', () => {
  it('parses a fenced JSON plan and strips surrounding prose', () => {
    const reply = 'Sure!\n```json\n[{"message":"feat(a): add","units":[{"file":"src/a.ts","id":1}]}]\n```';
    const plan = parseAtomicPlan(reply, files());
    expect(plan).toEqual([{ message: 'feat(a): add', units: [{ file: 'src/a.ts', id: 1 }] }]);
  });

  it('drops unknown files, unknown ids and duplicates', () => {
    const reply = JSON.stringify([
      { message: 'feat: ok', units: [{ file: 'src/a.ts', id: 0 }, { file: 'src/a.ts', id: 0 }] },
      { message: 'feat: bad', units: [{ file: 'src/missing.ts', id: 0 }, { file: 'src/a.ts', id: 9 }] },
      { message: 'feat: whole', units: [{ file: 'src/b.txt', id: 0 }] },
    ]);
    const plan = parseAtomicPlan(reply, files());
    expect(plan).toEqual([
      { message: 'feat: ok', units: [{ file: 'src/a.ts', id: 0 }] },
      { message: 'feat: whole', units: [{ file: 'src/b.txt', id: 0 }] },
    ]);
  });

  it('throws when there is nothing usable', () => {
    expect(() => parseAtomicPlan('no json here', files())).toThrow();
    expect(() => parseAtomicPlan('[{"message":"x","units":[{"file":"nope","id":0}]}]', files())).toThrow();
  });
});

describe('unassignedUnits', () => {
  it('reports units left out of the plan', () => {
    const plan = [{ message: 'feat(a): add', units: [{ file: 'src/a.ts', id: 1 }] }];
    expect(unassignedUnits(files(), plan)).toEqual([
      { file: 'src/a.ts', id: 0 },
      { file: 'src/b.txt', id: 0 },
    ]);
  });
});

describe('planAtomicCommits', () => {
  it('sends the instructions and returns the parsed plan', async () => {
    const requests: AiCompletionRequest[] = [];
    const reply = JSON.stringify([
      { message: 'fix(a): repair', units: [{ file: 'src/a.ts', id: 0 }] },
      { message: 'feat(a): add', units: [{ file: 'src/a.ts', id: 1 }, { file: 'src/b.txt', id: 0 }] },
    ]);
    const plan = await aiCapabilities.planAtomicCommits(fakeAi(reply, requests), { files: files() });
    expect(plan).toHaveLength(2);
    expect(requests[0].messages[1].content).toContain('atomic commits');
    expect(requests[0].messages[1].content).toContain('### src/b.txt (added)');
  });

  it('honours custom instructions', async () => {
    const requests: AiCompletionRequest[] = [];
    const reply = JSON.stringify([
      { message: 'ABC-1 feat(a): add', units: [{ file: 'src/a.ts', id: 0 }] },
    ]);
    await aiCapabilities.planAtomicCommits(fakeAi(reply, requests), {
      files: files(),
      style: { mode: 'custom', instructions: 'Group by ticket number.' },
    });
    expect(requests[0].messages[1].content).toContain('Group by ticket number.');
  });
});
