import { modelArgs } from '@/features/orchestra/roles';

export function launchWithPrompt(
  agentId: string,
  model: string | null | undefined,
  version: string | null | undefined,
  prompt: string,
): { args: string[]; initialPrompt?: string } {
  const text = prompt.trim();
  const base = modelArgs(agentId, model, version);
  if (!text) return { args: base };
  if (agentId === 'cursor') {
    return { args: [...base, text] };
  }
  return { args: base, initialPrompt: `${text}\r` };
}
