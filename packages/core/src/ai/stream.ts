import {
  AiAbortError,
  type AiCompletionRequest,
  type AiCompletionResult,
  type AiProvider,
  type AiStreamOptions,
} from './types';

export interface StreamParser {
  push(chunk: string): void;
  flush(): void;
}

export function createLineSplitter(onLine: (line: string) => void): StreamParser {
  let buffer = '';
  return {
    push(chunk: string) {
      buffer += chunk;
      let idx = buffer.indexOf('\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx).replace(/\r$/, '');
        buffer = buffer.slice(idx + 1);
        onLine(line);
        idx = buffer.indexOf('\n');
      }
    },
    flush() {
      if (buffer.length > 0) {
        const line = buffer.replace(/\r$/, '');
        buffer = '';
        onLine(line);
      }
    },
  };
}

export function createSseParser(onData: (data: string) => void): StreamParser {
  let dataLines: string[] = [];
  const dispatch = () => {
    if (dataLines.length === 0) return;
    const payload = dataLines.join('\n');
    dataLines = [];
    if (payload === '[DONE]') return;
    onData(payload);
  };
  const splitter = createLineSplitter((line) => {
    if (line === '') {
      dispatch();
      return;
    }
    if (line.startsWith(':')) return;
    if (line.startsWith('data:')) {
      const value = line.slice(5);
      dataLines.push(value.startsWith(' ') ? value.slice(1) : value);
    }
  });
  return {
    push(chunk: string) {
      splitter.push(chunk);
    },
    flush() {
      splitter.flush();
      dispatch();
    },
  };
}

export function createNdjsonParser(onJson: (value: unknown) => void): StreamParser {
  const splitter = createLineSplitter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return;
    }
    onJson(parsed);
  });
  return {
    push(chunk: string) {
      splitter.push(chunk);
    },
    flush() {
      splitter.flush();
    },
  };
}

export async function streamOrComplete(
  ai: AiProvider,
  request: AiCompletionRequest,
  options?: AiStreamOptions,
): Promise<AiCompletionResult> {
  if (options?.signal?.aborted) throw new AiAbortError();
  if (ai.stream && (options?.onDelta || options?.signal)) {
    return ai.stream(request, options);
  }
  const result = await ai.complete(request);
  if (options?.signal?.aborted) throw new AiAbortError();
  if (result.text) options?.onDelta?.(result.text);
  return result;
}
