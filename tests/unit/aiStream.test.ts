import { describe, expect, it } from 'vitest';
import {
  AiAbortError,
  createLineSplitter,
  createNdjsonParser,
  createSseParser,
  isAiAbortError,
  streamOrComplete,
  type AiProvider,
} from '@darkmagicstudios/core';

describe('createLineSplitter', () => {
  it('reconstructs lines split across arbitrary chunks and handles CRLF', () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));
    splitter.push('hel');
    splitter.push('lo\r\nwor');
    splitter.push('ld\nlast');
    expect(lines).toEqual(['hello', 'world']);
    splitter.flush();
    expect(lines).toEqual(['hello', 'world', 'last']);
  });
});

describe('createSseParser', () => {
  it('parses data frames split across chunks and ignores comments and [DONE]', () => {
    const frames: string[] = [];
    const parser = createSseParser((data) => frames.push(data));
    parser.push(': keep-alive\n\n');
    parser.push('event: content_block_delta\nda');
    parser.push('ta: {"text":"hi"}\n\n');
    parser.push('data: line1\ndata: line2\n\n');
    parser.push('data: [DONE]\n\n');
    parser.flush();
    expect(frames).toEqual(['{"text":"hi"}', 'line1\nline2']);
  });

  it('flushes a trailing frame without a blank line terminator', () => {
    const frames: string[] = [];
    const parser = createSseParser((data) => frames.push(data));
    parser.push('data: {"ok":true}');
    expect(frames).toEqual([]);
    parser.flush();
    expect(frames).toEqual(['{"ok":true}']);
  });
});

describe('createNdjsonParser', () => {
  it('parses newline-delimited JSON objects split across chunks and ignores invalid lines', () => {
    const items: unknown[] = [];
    const parser = createNdjsonParser((item) => items.push(item));
    parser.push('{"a":1}\n{"b":');
    parser.push('2}\nnot-json\n{"c":3}');
    parser.flush();
    expect(items).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }]);
  });
});

describe('streamOrComplete', () => {
  const req = { messages: [{ role: 'user' as const, content: 'hi' }] };

  it('uses provider.stream when implemented', async () => {
    const deltas: string[] = [];
    const provider: AiProvider = {
      id: 'openai',
      label: 'Fake',
      async complete() {
        throw new Error('should not call complete');
      },
      async stream(_request, options) {
        options?.onDelta?.('he');
        options?.onDelta?.('llo');
        return { text: 'hello', model: 'm', provider: 'openai' };
      },
      async ping() {
        return true;
      },
    };
    const result = await streamOrComplete(provider, req, { onDelta: (d) => deltas.push(d) });
    expect(result.text).toBe('hello');
    expect(deltas).toEqual(['he', 'llo']);
  });

  it('falls back to complete and emits full text when provider has no stream()', async () => {
    const deltas: string[] = [];
    const provider: AiProvider = {
      id: 'openai',
      label: 'Fake',
      async complete() {
        return { text: 'buffered', model: 'm', provider: 'openai' };
      },
      async ping() {
        return true;
      },
    };
    const result = await streamOrComplete(provider, req, { onDelta: (d) => deltas.push(d) });
    expect(result.text).toBe('buffered');
    expect(deltas).toEqual(['buffered']);
  });

  it('rejects immediately with AiAbortError when signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const provider: AiProvider = {
      id: 'openai',
      label: 'Fake',
      async complete() {
        return { text: 'never', model: 'm', provider: 'openai' };
      },
      async ping() {
        return true;
      },
    };
    const err = await streamOrComplete(provider, req, { signal: controller.signal }).catch((e) => e);
    expect(err).toBeInstanceOf(AiAbortError);
    expect(isAiAbortError(err)).toBe(true);
  });
});
