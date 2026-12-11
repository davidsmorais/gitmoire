import { describe, expect, it } from 'vitest';
import {
  createAiProvider,
  isOpenAiReasoningModel,
  streamOrComplete,
  type AiConfig,
  type CliStreamRunner,
  type HttpRequest,
  type HttpStreamClient,
} from '@darkmagicstudios/core';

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

describe('ai providers streaming', () => {
  function fakeHttpStream(
    chunks: string[],
    opts: { status?: number; errorBody?: string; onRequest?: (req: HttpRequest) => void } = {},
  ): HttpStreamClient {
    return async (req, handlers) => {
      opts.onRequest?.(req);
      const status = opts.status ?? 200;
      if (status < 200 || status >= 300) {
        return { status, error: opts.errorBody ?? 'error' };
      }
      for (const chunk of chunks) {
        handlers.onChunk(chunk);
      }
      return { status };
    };
  }

  it('openai streams SSE deltas split across chunks with stream: true', async () => {
    let sentReq: HttpRequest | null = null;
    const deltas: string[] = [];
    const provider = createAiProvider(
      { provider: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' },
      fakeHttp('{}'),
      undefined,
      fakeHttpStream(
        [
          'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
          'data: {"choices":[{"delta":{"con',
          'tent":"world"}}]}\n\ndata: [DONE]\n\n',
        ],
        { onRequest: (r) => (sentReq = r) },
      ),
    );
    const result = await provider.stream!(request, { onDelta: (d) => deltas.push(d) });
    expect(JSON.parse(sentReq!.body ?? '{}')).toMatchObject({ stream: true });
    expect(deltas).toEqual(['Hello ', 'world']);
    expect(result.text).toBe('Hello world');
  });

  it('anthropic streams content_block_delta SSE events', async () => {
    let sentReq: HttpRequest | null = null;
    const deltas: string[] = [];
    const provider = createAiProvider(
      { provider: 'anthropic', apiKey: 'sk-ant', model: 'claude-3-5-sonnet' },
      fakeHttp('{}'),
      undefined,
      fakeHttpStream(
        [
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Hi "}}\n\n',
          'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"there"}}\n\n',
          'event: message_stop\ndata: {"type":"message_stop"}\n\n',
        ],
        { onRequest: (r) => (sentReq = r) },
      ),
    );
    const result = await provider.stream!(request, { onDelta: (d) => deltas.push(d) });
    expect(JSON.parse(sentReq!.body ?? '{}')).toMatchObject({ stream: true });
    expect(deltas).toEqual(['Hi ', 'there']);
    expect(result.text).toBe('Hi there');
  });

  it('gemini uses streamGenerateContent?alt=sse and streams candidate parts', async () => {
    let sentUrl = '';
    const deltas: string[] = [];
    const provider = createAiProvider(
      { provider: 'gemini', apiKey: 'gm-key', model: 'gemini-2.0-flash' },
      fakeHttp('{}'),
      undefined,
      fakeHttpStream(
        [
          'data: {"candidates":[{"content":{"parts":[{"text":"Part 1 "}]}}]}\n\n',
          'data: {"candidates":[{"content":{"parts":[{"text":"Part 2"}]}}]}\n\n',
        ],
        { onRequest: (r) => (sentUrl = r.url) },
      ),
    );
    const result = await provider.stream!(request, { onDelta: (d) => deltas.push(d) });
    expect(sentUrl).toContain(':streamGenerateContent?alt=sse');
    expect(deltas).toEqual(['Part 1 ', 'Part 2']);
    expect(result.text).toBe('Part 1 Part 2');
  });

  it('ollama streams NDJSON message chunks with stream: true', async () => {
    let sentReq: HttpRequest | null = null;
    const deltas: string[] = [];
    const provider = createAiProvider(
      { provider: 'ollama', apiKey: '', model: 'llama3' },
      fakeHttp('{}'),
      undefined,
      fakeHttpStream(
        [
          '{"message":{"content":"One "},"done":false}\n{"mess',
          'age":{"content":"two"},"done":true}\n',
        ],
        { onRequest: (r) => (sentReq = r) },
      ),
    );
    const result = await provider.stream!(request, { onDelta: (d) => deltas.push(d) });
    expect(JSON.parse(sentReq!.body ?? '{}')).toMatchObject({ stream: true });
    expect(deltas).toEqual(['One ', 'two']);
    expect(result.text).toBe('One two');
  });

  it('ollama propagates mid-stream NDJSON error payloads instead of succeeding with partial text', async () => {
    const provider = createAiProvider(
      { provider: 'ollama', apiKey: '', model: 'llama3' },
      fakeHttp('{}'),
      undefined,
      fakeHttpStream([
        '{"message":{"content":"partial"},"done":false}\n',
        '{"error":"model runner crashed"}\n',
      ]),
    );
    await expect(provider.stream!(request)).rejects.toThrow(/model runner crashed/);
  });

  it('surfaces non-2xx HTTP status errors when streaming', async () => {
    const provider = createAiProvider(
      { provider: 'openai', apiKey: 'sk-bad', model: 'gpt-4o-mini' },
      fakeHttp('{}'),
      undefined,
      fakeHttpStream([], { status: 401, errorBody: 'Unauthorized' }),
    );
    await expect(provider.stream!(request)).rejects.toThrow(/401.*Unauthorized/s);
  });

  it('falls back to complete() when no httpStream transport is provided', async () => {
    const deltas: string[] = [];
    const provider = createAiProvider(
      { provider: 'openai', apiKey: 'sk-test', model: 'gpt-4o-mini' },
      fakeHttp(JSON.stringify({ choices: [{ message: { content: 'fallback' } }] })),
    );
    expect(provider.stream).toBeUndefined();
    const result = await streamOrComplete(provider, request, { onDelta: (d) => deltas.push(d) });
    expect(result.text).toBe('fallback');
    expect(deltas).toEqual(['fallback']);
  });

  it('streams stdout for stdout-capable CLI agents like claude', async () => {
    const deltas: string[] = [];
    const cliStream: CliStreamRunner = async (_req, handlers) => {
      handlers.onChunk('Hello ');
      handlers.onChunk('from CLI');
      return { status: 0, stdout: 'Hello from CLI', stderr: '' };
    };
    const provider = createAiProvider(
      { provider: 'cli', cliAgent: 'claude', apiKey: '', model: '' },
      fakeHttp('{}'),
      async () => {
        throw new Error('should stream');
      },
      undefined,
      cliStream,
    );
    const result = await provider.stream!(request, { onDelta: (d) => deltas.push(d) });
    expect(deltas).toEqual(['Hello ', 'from CLI']);
    expect(result.text).toBe('Hello from CLI');
  });

  it('keeps buffered fallback for {OUTPUT_FILE} CLI agents like codex', async () => {
    const deltas: string[] = [];
    const provider = createAiProvider(
      { provider: 'cli', cliAgent: 'codex', apiKey: '', model: '' },
      fakeHttp('{}'),
      async () => ({ status: 0, stdout: '', stderr: '', output: 'buffered codex output' }),
      undefined,
      async () => {
        throw new Error('codex should not stream stdout');
      },
    );
    expect(provider.stream).toBeUndefined();
    const result = await streamOrComplete(provider, request, { onDelta: (d) => deltas.push(d) });
    expect(result.text).toBe('buffered codex output');
    expect(deltas).toEqual(['buffered codex output']);
  });
});
