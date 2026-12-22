import type { TaskProvider } from './types';

const providers = new Map<string, TaskProvider>();

export function registerTaskProvider(provider: TaskProvider): void {
  providers.set(provider.meta.id, provider);
}

export function getTaskProvider(id: string): TaskProvider | undefined {
  return providers.get(id);
}

export function listTaskProviders(): TaskProvider[] {
  return [...providers.values()];
}

export function clearTaskProvidersForTest(): void {
  providers.clear();
}
