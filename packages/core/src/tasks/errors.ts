import { ForgeError } from '../forge/types';
import type { TaskProviderErrorCode } from './types';

function isLinearRateLimited(body: string): boolean {
  try {
    const parsed = JSON.parse(body) as { errors?: Array<{ message?: string; extensions?: { code?: string } }> };
    return (parsed.errors ?? []).some(
      (entry) =>
        entry.extensions?.code === 'RATELIMITED' ||
        (entry.message ?? '').toUpperCase().includes('RATELIMITED'),
    );
  } catch {
    return body.toUpperCase().includes('RATELIMITED');
  }
}

export function classifyTaskProviderError(error: unknown): { code: TaskProviderErrorCode; message: string } {
  if (error instanceof ForgeError) {
    if (error.status === 401 || error.status === 403) {
      return { code: 'auth', message: error.message };
    }
    if (error.status === 429) {
      return { code: 'rate_limit', message: error.message };
    }
    if (error.forge === 'linear' && error.message.toUpperCase().includes('RATELIMITED')) {
      return { code: 'rate_limit', message: error.message };
    }
    if (error.forge === 'linear') {
      return { code: 'provider', message: error.message };
    }
    return { code: 'provider', message: error.message };
  }
  const message = (error as { message?: string }).message ?? String(error);
  const lower = message.toLowerCase();
  if (
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('failed to fetch') ||
    lower.startsWith('request failed')
  ) {
    return { code: 'offline', message };
  }
  if (lower.includes('rate limit') || lower.includes('429') || lower.includes('ratelimited')) {
    return { code: 'rate_limit', message };
  }
  if (lower.includes('api key') || lower.includes('rejected') || lower.includes('unauthorized')) {
    return { code: 'auth', message };
  }
  return { code: 'unknown', message };
}

export function classifyHttpTaskError(status: number, body: string, forge = 'linear'): Error {
  if (status === 401 || status === 403) {
    return new ForgeError('Linear rejected the API key — check it in Settings → Issues.', forge, status);
  }
  if (status === 429 || (status === 400 && isLinearRateLimited(body))) {
    return new ForgeError('Linear rate limit exceeded — wait a moment and refresh.', forge, 429);
  }
  if (status < 200 || status >= 300) {
    return new ForgeError(`Linear request failed (${status})`, forge, status);
  }
  return new ForgeError('Linear request failed', forge, status);
}

export function taskProviderErrorMessage(code: TaskProviderErrorCode): string {
  switch (code) {
    case 'auth':
      return 'Credential expired or rejected — reconnect in Settings → Issues.';
    case 'rate_limit':
      return 'Rate limited — wait a moment and refresh.';
    case 'offline':
      return 'Offline — check your network connection.';
    case 'not_found':
      return 'Task source not found for this repository.';
    default:
      return 'Could not load tasks from this provider.';
  }
}
