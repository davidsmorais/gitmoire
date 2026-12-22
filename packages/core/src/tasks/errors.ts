import { ForgeError } from '../forge/types';
import type { TaskProviderErrorCode } from './types';

export function classifyTaskProviderError(error: unknown): { code: TaskProviderErrorCode; message: string } {
  if (error instanceof ForgeError) {
    if (error.status === 401 || error.status === 403) {
      return { code: 'auth', message: error.message };
    }
    if (error.status === 429) {
      return { code: 'rate_limit', message: error.message };
    }
    if (error.forge === 'linear') {
      return { code: 'provider', message: error.message };
    }
    return { code: 'provider', message: error.message };
  }
  const message = (error as { message?: string }).message ?? String(error);
  const lower = message.toLowerCase();
  if (lower.includes('network') || lower.includes('offline') || lower.includes('failed to fetch')) {
    return { code: 'offline', message };
  }
  if (lower.includes('rate limit') || lower.includes('429')) {
    return { code: 'rate_limit', message };
  }
  if (lower.includes('api key') || lower.includes('rejected') || lower.includes('unauthorized')) {
    return { code: 'auth', message };
  }
  return { code: 'unknown', message };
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