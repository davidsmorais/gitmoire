import { createAiProvider, type AiProvider } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';

export function getAiProvider(): AiProvider {
  const { ai } = useSettings.getState();
  return createAiProvider(
    {
      ...ai,
      baseUrl: ai.baseUrl || undefined,
    },
    (request) => ipc.httpRequest(request),
    (request) => ipc.aiCliRun(request),
    (request, handlers) => ipc.httpStream(request, handlers),
    (request, handlers) => ipc.aiCliStream(request, handlers),
  );
}

export function aiConfigured(): boolean {
  const { ai } = useSettings.getState();
  if (ai.provider === 'cli') return !!ai.cliAgent;
  if (ai.provider === 'ollama' || ai.provider === 'lmstudio') return !!ai.model;
  return !!ai.apiKey && !!ai.model;
}
