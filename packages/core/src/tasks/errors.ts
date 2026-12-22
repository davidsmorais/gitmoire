import { ForgeError } from '../forge/types';
import type { TaskDisconnectReason, TaskProviderErrorCode } from './types';

export function isEngineNotFoundError(error: unknown): boolean {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: string }).code;
    if (code === 'not_found') return true;
  }
  const message = ((error as { message?: string }).message ?? String(error)).toLowerCase();
  return message.includes('no such file') || message.includes('not found');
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

export function disconnectMessage(
  providerId: string,
  reason: TaskDisconnectReason,
  lookup: (id: string) => { meta: { disconnectedHint?: string; disconnectedHints?: Partial<Record<TaskDisconnectReason, string>> } } | undefined,
): string {
  const meta = lookup(providerId)?.meta;
  const specific = meta?.disconnectedHints?.[reason];
  if (specific) return specific;
  return meta?.disconnectedHint ?? 'Provider not connected.';
}
