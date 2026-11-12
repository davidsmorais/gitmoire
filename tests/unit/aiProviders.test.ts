import { describe, expect, it } from 'vitest';
import { createAiProvider, isOpenAiReasoningModel, type AiConfig, type HttpRequest } from '@darkmagicstudios/core';

function fakeHttp(body: string, status = 200) {
  return async (_req: HttpRequest) => ({ status, body });
}

const request = { messages: [{ role: 'user' as const, content: 'hi' }] };

describe('ai providers empty-content handling', () => {
  const openAiConfig: AiConfig = { provider: 'openai', apiKey: 'sk-test', model: 'gpt-test' };
  const ollamaConfig: AiConfig = { provider: 'ollama', apiKey: '', model: 'llama-test' };

  it('openai-compatible rejects an empty content string', async () => {
    const provider = createAiProvider(
      openAiConfig,
      fakeHttp(JSON.stringify({ choices: [{ message: { content: '' } }] })),
    );
    await expect(provider.complete(request)).rejects.toThrow(/returned no content/);
  });

  it('openai-compatible rejects whitespace-only content', async () => {
    const provider = createAiProvider(
      openAiConfig,
      fakeHttp(JSON.stringify({ choices: [{ message: { content: '  \n ' } }] })),
    );
    await expect(provider.complete(request)).rejects.toThrow(/returned no content/);
  });

  it('openai-compatible rejects a missing choices array', async () => {
    const provider = createAiProvider(openAiConfig, fakeHttp(JSON.stringify({})));
    await expect(provider.complete(request)).rejects.toThrow(/returned no content/);
  });

  it('openai-compatible surfaces HTTP error status and body', async () => {
    const provider = createAiProvider(
      openAiConfig,
      fakeHttp(JSON.stringify({ error: { message: 'invalid api key' } }), 401),
    );
    await expect(provider.complete(request)).rejects.toThrow(/401.*invalid api key/s);
  });

  it('openai-compatible returns real content untouched', async () => {
    const provider = createAiProvider(
      openAiConfig,
      fakeHttp(JSON.stringify({ choices: [{ message: { content: 'looks good' } }] })),
    );
    await expect(provider.complete(request)).resolves.toMatchObject({ text: 'looks good' });
  });

  it('ollama rejects an empty content string', async () => {
    const provider = createAiProvider(
      ollamaConfig,
      fakeHttp(JSON.stringify({ message: { content: '' } })),
    );
    await expect(provider.complete(request)).rejects.toThrow(/returned no content/);
  });

  it('ollama returns real content untouched', async () => {
    const provider = createAiProvider(
      ollamaConfig,
      fakeHttp(JSON.stringify({ message: { content: 'fine' } })),
    );
    await expect(provider.complete(request)).resolves.toMatchObject({ text: 'fine' });
  });
});

describe('openai request shaping', () => {
  const capture = (responses: Array<{ status?: number; body: string }>) => {
    const sent: Array<Record<string, unknown>> = [];
    const http = async (req: HttpRequest) => {
      sent.push(JSON.parse(req.body ?? '{}'));
      const next = responses.shift() ?? responses[0];
      return { status: next?.status ?? 200, body: next?.body ?? '{}' };
    };
    return { sent, http };
  };
  const ok = (content: string, finish = 'stop') =>
    JSON.stringify({ choices: [{ message: { content }, finish_reason: finish }] });
  const req = { messages: [{ role: 'user' as const, content: 'hi' }], maxTokens: 500, temperature: 0.3 };

  it('classic models keep max_tokens and temperature', async () => {
    const { sent, http } = capture([{ body: ok('x') }]);
    await createAiProvider({ provider: 'openai', apiKey: 'k', model: 'gpt-4o-mini' }, http).complete(req);
    expect(sent[0]).toMatchObject({ max_tokens: 500, temperature: 0.3 });
    expect(sent[0]).not.toHaveProperty('max_completion_tokens');
  });

  it.each(['o1', 'o3-mini', 'o4-mini', 'gpt-5', 'gpt-5-mini', 'GPT-5.1'])(
    '%s uses max_completion_tokens with headroom and no temperature',
    async (model) => {
      const { sent, http } = capture([{ body: ok('x') }]);
      await createAiProvider({ provider: 'openai', apiKey: 'k', model }, http).complete(req);
      expect(sent[0]).not.toHaveProperty('max_tokens');
      expect(sent[0]).not.toHaveProperty('temperature');
      expect(sent[0]?.max_completion_tokens).toBeGreaterThan(500 + 4000);
      expect(sent[0]).not.toHaveProperty('reasoning_effort');
    },
  );

  it('gpt-5-chat is not treated as a reasoning model', () => {
    expect(isOpenAiReasoningModel('gpt-5-chat-latest')).toBe(false);
    expect(isOpenAiReasoningModel('gpt-4.1')).toBe(false);
  });

  it('passes reasoning effort when configured', async () => {
    const { sent, http } = capture([{ body: ok('x') }]);
    await createAiProvider(
      { provider: 'openai', apiKey: 'k', model: 'o3', reasoningEffort: 'low' },
      http,
    ).complete(req);
    expect(sent[0]).toMatchObject({ reasoning_effort: 'low' });
  });

  it('lm studio keeps classic params even for o-style names', async () => {
    const { sent, http } = capture([{ body: ok('x') }]);
    await createAiProvider({ provider: 'lmstudio', apiKey: '', model: 'o3-local' }, http).complete(req);
    expect(sent[0]).toMatchObject({ max_tokens: 500 });
  });

  it('retries once with a bigger budget when a reasoning model runs out while thinking', async () => {
    const { sent, http } = capture([{ body: ok('', 'length') }, { body: ok('done') }]);
    const result = await createAiProvider({ provider: 'openai', apiKey: 'k', model: 'gpt-5' }, http).complete(req);
    expect(result.text).toBe('done');
    expect(sent).toHaveLength(2);
    expect(sent[1]?.max_completion_tokens).toBeGreaterThan(sent[0]?.max_completion_tokens as number);
  });

  it('does not retry classic models on empty output', async () => {
    const { sent, http } = capture([{ body: ok('', 'length') }]);
    await expect(
      createAiProvider({ provider: 'openai', apiKey: 'k', model: 'gpt-4o' }, http).complete(req),
    ).rejects.toThrow(/no content/);
    expect(sent).toHaveLength(1);
  });
});
