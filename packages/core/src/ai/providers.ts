import {
  AiAbortError,
  AiError,
  isAiAbortError,
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiConfig,
  type AiProvider,
  type AiProviderKind,
  type AiStreamOptions,
  type CliRunner,
  type CliStreamRunner,
  type HttpClient,
  type HttpStreamClient,
} from './types';
import { cliAgentProvider } from './cliAgents';
import { createNdjsonParser, createSseParser, type StreamParser } from './stream';

async function postJson(
  http: HttpClient,
  url: string,
  headers: Record<string, string>,
  payload: unknown,
  provider: string,
): Promise<unknown> {
  const res = await http({
    url,
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
  if (res.status < 200 || res.status >= 300) {
    throw new AiError(`${provider} request failed (${res.status}): ${res.body.slice(0, 300)}`, provider, res.status);
  }
  try {
    return JSON.parse(res.body);
  } catch {
    throw new AiError(`${provider} returned invalid JSON`, provider);
  }
}

async function postStream(
  httpStream: HttpStreamClient,
  url: string,
  headers: Record<string, string>,
  payload: unknown,
  provider: string,
  parser: StreamParser,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new AiAbortError();
  let streamError: unknown = null;
  try {
    const res = await httpStream(
      {
        url,
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(payload),
      },
      {
        signal,
        onChunk(chunk) {
          if (streamError) return;
          try {
            parser.push(chunk);
          } catch (error) {
            streamError = error;
          }
        },
      },
    );
    if (res.status < 200 || res.status >= 300) {
      const detail = res.error ? `: ${res.error.slice(0, 300)}` : '';
      throw new AiError(`${provider} request failed (${res.status})${detail}`, provider, res.status);
    }
  } catch (error) {
    if (isAiAbortError(error) || signal?.aborted) throw new AiAbortError();
    if (error instanceof AiError) throw error;
    const status = typeof (error as { status?: unknown })?.status === 'number'
      ? (error as { status: number }).status
      : undefined;
    const detail = error instanceof Error ? error.message : String(error);
    if (status) {
      throw new AiError(`${provider} request failed (${status}): ${detail.slice(0, 300)}`, provider, status);
    }
    throw new AiError(`${provider} request failed: ${detail.slice(0, 300)}`, provider);
  }
  if (streamError) throw streamError;
  if (signal?.aborted) throw new AiAbortError();
  parser.flush();
}

const REASONING_MODEL = /^(o\d|gpt-5(?!-chat))/i;
const REASONING_HEADROOM = 8192;
const DEFAULT_MAX_TOKENS = 1024;

export function isOpenAiReasoningModel(model: string): boolean {
  return REASONING_MODEL.test(model.trim().replace(/^.*\//, ''));
}

export function openAiRequestBody(
  id: AiProviderKind,
  config: AiConfig,
  request: AiCompletionRequest,
  budget = request.maxTokens ?? DEFAULT_MAX_TOKENS,
): Record<string, unknown> {
  if (id === 'openai' && isOpenAiReasoningModel(config.model)) {
    return {
      model: config.model,
      messages: request.messages,
      max_completion_tokens: budget + REASONING_HEADROOM,
      ...(config.reasoningEffort ? { reasoning_effort: config.reasoningEffort } : {}),
    };
  }
  return {
    model: config.model,
    messages: request.messages,
    max_tokens: budget,
    temperature: request.temperature ?? 0.4,
  };
}

type ChatCompletion = { choices?: Array<{ message?: { content?: string }; finish_reason?: string }> };
type ChatCompletionChunk = {
  choices?: Array<{ delta?: { content?: string }; finish_reason?: string | null }>;
  error?: { message?: string };
};

function openAiCompatible(
  id: AiProviderKind,
  label: string,
  http: HttpClient,
  config: AiConfig,
  defaultBaseUrl: string,
  httpStream?: HttpStreamClient,
): AiProvider {
  const baseUrl = (config.baseUrl || defaultBaseUrl).replace(/\/$/, '');
  const authHeaders = (): Record<string, string> =>
    config.apiKey ? { authorization: `Bearer ${config.apiKey}` } : {};
  const send = async (request: AiCompletionRequest, budget?: number) =>
    (await postJson(
      http,
      `${baseUrl}/chat/completions`,
      authHeaders(),
      openAiRequestBody(id, config, request, budget),
      label,
    )) as ChatCompletion;
  const sendStream = async (
    request: AiCompletionRequest,
    options: AiStreamOptions | undefined,
    budget?: number,
  ): Promise<{ text: string; finishReason: string | null }> => {
    let text = '';
    let finishReason: string | null = null;
    const parser = createSseParser((data) => {
      let parsed: ChatCompletionChunk;
      try {
        parsed = JSON.parse(data) as ChatCompletionChunk;
      } catch {
        return;
      }
      if (parsed.error?.message) {
        throw new AiError(`${label} stream error: ${parsed.error.message}`, label);
      }
      const choice = parsed.choices?.[0];
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      const delta = choice?.delta?.content;
      if (typeof delta === 'string' && delta.length > 0) {
        text += delta;
        options?.onDelta?.(delta);
      }
    });
    await postStream(
      httpStream!,
      `${baseUrl}/chat/completions`,
      authHeaders(),
      { ...openAiRequestBody(id, config, request, budget), stream: true },
      label,
      parser,
      options?.signal,
    );
    return { text, finishReason };
  };
  return {
    id,
    label,
    async complete(request: AiCompletionRequest): Promise<AiCompletionResult> {
      let data = await send(request);
      let text = data.choices?.[0]?.message?.content;
      const ranOut = data.choices?.[0]?.finish_reason === 'length';
      const empty = typeof text !== 'string' || !text.trim();
      if (empty && ranOut && id === 'openai' && isOpenAiReasoningModel(config.model)) {
        data = await send(request, (request.maxTokens ?? DEFAULT_MAX_TOKENS) * 4);
        text = data.choices?.[0]?.message?.content;
      }
      if (typeof text !== 'string' || !text.trim()) throw new AiError(`${label} returned no content`, label);
      return { text, model: config.model, provider: id };
    },
    ...(httpStream
      ? {
          async stream(
            request: AiCompletionRequest,
            options?: AiStreamOptions,
          ): Promise<AiCompletionResult> {
            let outcome = await sendStream(request, options);
            const ranOut = outcome.finishReason === 'length';
            if (!outcome.text.trim() && ranOut && id === 'openai' && isOpenAiReasoningModel(config.model)) {
              outcome = await sendStream(
                request,
                options,
                (request.maxTokens ?? DEFAULT_MAX_TOKENS) * 4,
              );
            }
            if (!outcome.text.trim()) throw new AiError(`${label} returned no content`, label);
            return { text: outcome.text, model: config.model, provider: id };
          },
        }
      : {}),
    async ping() {
      try {
        const res = await http({
          url: `${baseUrl}/models`,
          method: 'GET',
          headers: authHeaders(),
        });
        return res.status >= 200 && res.status < 300;
      } catch {
        return false;
      }
    },
  };
}

function anthropicProvider(
  http: HttpClient,
  config: AiConfig,
  httpStream?: HttpStreamClient,
): AiProvider {
  const baseUrl = (config.baseUrl || 'https://api.anthropic.com').replace(/\/$/, '');
  const buildBody = (request: AiCompletionRequest, stream?: boolean) => {
    const system = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    return {
      model: config.model,
      max_tokens: request.maxTokens ?? 1024,
      temperature: request.temperature ?? 0.4,
      ...(system ? { system } : {}),
      ...(stream ? { stream: true } : {}),
      messages: request.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content })),
    };
  };
  const headers = { 'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01' };
  return {
    id: 'anthropic',
    label: 'Anthropic',
    async complete(request): Promise<AiCompletionResult> {
      const data = (await postJson(
        http,
        `${baseUrl}/v1/messages`,
        headers,
        buildBody(request),
        'Anthropic',
      )) as { content?: Array<{ type: string; text?: string }> };
      const text = data.content
        ?.filter((c) => c.type === 'text')
        .map((c) => c.text ?? '')
        .join('');
      if (!text) throw new AiError('Anthropic returned no content', 'anthropic');
      return { text, model: config.model, provider: 'anthropic' };
    },
    ...(httpStream
      ? {
          async stream(
            request: AiCompletionRequest,
            options?: AiStreamOptions,
          ): Promise<AiCompletionResult> {
            let text = '';
            const parser = createSseParser((data) => {
              let parsed: {
                type?: string;
                delta?: { type?: string; text?: string };
                error?: { message?: string };
              };
              try {
                parsed = JSON.parse(data);
              } catch {
                return;
              }
              if (parsed.type === 'error') {
                throw new AiError(
                  `Anthropic stream error: ${parsed.error?.message || 'unknown error'}`,
                  'anthropic',
                );
              }
              if (
                parsed.type === 'content_block_delta' &&
                parsed.delta?.type === 'text_delta' &&
                typeof parsed.delta.text === 'string' &&
                parsed.delta.text.length > 0
              ) {
                text += parsed.delta.text;
                options?.onDelta?.(parsed.delta.text);
              }
            });
            await postStream(
              httpStream,
              `${baseUrl}/v1/messages`,
              headers,
              buildBody(request, true),
              'Anthropic',
              parser,
              options?.signal,
            );
            if (!text.trim()) throw new AiError('Anthropic returned no content', 'anthropic');
            return { text, model: config.model, provider: 'anthropic' };
          },
        }
      : {}),
    async ping() {
      try {
        const result = await this.complete({
          messages: [{ role: 'user', content: 'ping' }],
          maxTokens: 8,
        });
        return result.text.length > 0;
      } catch {
        return false;
      }
    },
  };
}

function geminiProvider(
  http: HttpClient,
  config: AiConfig,
  httpStream?: HttpStreamClient,
): AiProvider {
  const baseUrl = (config.baseUrl || 'https://generativelanguage.googleapis.com').replace(/\/$/, '');
  const buildBody = (request: AiCompletionRequest) => {
    const system = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    return {
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      contents: request.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
      generationConfig: {
        maxOutputTokens: request.maxTokens ?? 1024,
        temperature: request.temperature ?? 0.4,
      },
    };
  };
  return {
    id: 'gemini',
    label: 'Google Gemini',
    async complete(request): Promise<AiCompletionResult> {
      const data = (await postJson(
        http,
        `${baseUrl}/v1beta/models/${config.model}:generateContent?key=${config.apiKey}`,
        {},
        buildBody(request),
        'Gemini',
      )) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
      if (!text) throw new AiError('Gemini returned no content', 'gemini');
      return { text, model: config.model, provider: 'gemini' };
    },
    ...(httpStream
      ? {
          async stream(
            request: AiCompletionRequest,
            options?: AiStreamOptions,
          ): Promise<AiCompletionResult> {
            let text = '';
            const parser = createSseParser((data) => {
              let parsed: {
                candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
                error?: { message?: string };
              };
              try {
                parsed = JSON.parse(data);
              } catch {
                return;
              }
              if (parsed.error?.message) {
                throw new AiError(`Gemini stream error: ${parsed.error.message}`, 'gemini');
              }
              const delta = parsed.candidates?.[0]?.content?.parts
                ?.map((p) => p.text ?? '')
                .join('');
              if (delta) {
                text += delta;
                options?.onDelta?.(delta);
              }
            });
            await postStream(
              httpStream,
              `${baseUrl}/v1beta/models/${config.model}:streamGenerateContent?alt=sse&key=${config.apiKey}`,
              {},
              buildBody(request),
              'Gemini',
              parser,
              options?.signal,
            );
            if (!text.trim()) throw new AiError('Gemini returned no content', 'gemini');
            return { text, model: config.model, provider: 'gemini' };
          },
        }
      : {}),
    async ping() {
      try {
        const res = await http({
          url: `${baseUrl}/v1beta/models?key=${config.apiKey}`,
          method: 'GET',
          headers: {},
        });
        return res.status >= 200 && res.status < 300;
      } catch {
        return false;
      }
    },
  };
}

function ollamaProvider(
  http: HttpClient,
  config: AiConfig,
  httpStream?: HttpStreamClient,
): AiProvider {
  const baseUrl = (config.baseUrl || 'http://localhost:11434').replace(/\/$/, '');
  return {
    id: 'ollama',
    label: 'Ollama',
    async complete(request): Promise<AiCompletionResult> {
      const data = (await postJson(
        http,
        `${baseUrl}/api/chat`,
        {},
        {
          model: config.model,
          messages: request.messages,
          stream: false,
          options: { temperature: request.temperature ?? 0.4 },
        },
        'Ollama',
      )) as { message?: { content?: string } };
      const text = data.message?.content;
      if (typeof text !== 'string' || !text.trim()) throw new AiError('Ollama returned no content', 'ollama');
      return { text, model: config.model, provider: 'ollama' };
    },
    ...(httpStream
      ? {
          async stream(
            request: AiCompletionRequest,
            options?: AiStreamOptions,
          ): Promise<AiCompletionResult> {
            let text = '';
            const parser = createNdjsonParser((value) => {
              const parsed = value as { message?: { content?: string }; error?: string };
              if (parsed.error) {
                throw new AiError(`Ollama stream error: ${parsed.error}`, 'ollama');
              }
              const delta = parsed.message?.content;
              if (typeof delta === 'string' && delta.length > 0) {
                text += delta;
                options?.onDelta?.(delta);
              }
            });
            await postStream(
              httpStream,
              `${baseUrl}/api/chat`,
              {},
              {
                model: config.model,
                messages: request.messages,
                stream: true,
                options: { temperature: request.temperature ?? 0.4 },
              },
              'Ollama',
              parser,
              options?.signal,
            );
            if (!text.trim()) throw new AiError('Ollama returned no content', 'ollama');
            return { text, model: config.model, provider: 'ollama' };
          },
        }
      : {}),
    async ping() {
      try {
        const res = await http({ url: `${baseUrl}/api/tags`, method: 'GET', headers: {} });
        return res.status >= 200 && res.status < 300;
      } catch {
        return false;
      }
    },
  };
}

export function createAiProvider(
  config: AiConfig,
  http: HttpClient,
  cli?: CliRunner,
  httpStream?: HttpStreamClient,
  cliStream?: CliStreamRunner,
): AiProvider {
  switch (config.provider) {
    case 'cli':
      if (!cli) throw new AiError('CLI agents need the desktop app', 'cli');
      return cliAgentProvider(config, cli, cliStream);
    case 'openai':
      return openAiCompatible('openai', 'OpenAI', http, config, 'https://api.openai.com/v1', httpStream);
    case 'lmstudio':
      return openAiCompatible('lmstudio', 'LM Studio', http, config, 'http://localhost:1234/v1', httpStream);
    case 'anthropic':
      return anthropicProvider(http, config, httpStream);
    case 'gemini':
      return geminiProvider(http, config, httpStream);
    case 'ollama':
      return ollamaProvider(http, config, httpStream);
  }
}

export const AI_PROVIDER_PRESETS: Record<
  AiProviderKind,
  { label: string; defaultModel: string; needsApiKey: boolean; defaultBaseUrl: string }
> = {
  cli: { label: 'Installed AI CLI (Claude Code, Codex…)', defaultModel: '', needsApiKey: false, defaultBaseUrl: '' },
  openai: { label: 'OpenAI', defaultModel: 'gpt-4o-mini', needsApiKey: true, defaultBaseUrl: 'https://api.openai.com/v1' },
  anthropic: { label: 'Anthropic', defaultModel: 'claude-sonnet-5', needsApiKey: true, defaultBaseUrl: 'https://api.anthropic.com' },
  gemini: { label: 'Google Gemini', defaultModel: 'gemini-2.0-flash', needsApiKey: true, defaultBaseUrl: 'https://generativelanguage.googleapis.com' },
  ollama: { label: 'Ollama', defaultModel: 'llama3.1', needsApiKey: false, defaultBaseUrl: 'http://localhost:11434' },
  lmstudio: { label: 'LM Studio', defaultModel: 'local-model', needsApiKey: false, defaultBaseUrl: 'http://localhost:1234/v1' },
};
