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
  if (agentId === 'opencode') {
    // The TUI drops text pasted into the terminal before it is ready, so hand the prompt over via
    // --prompt and only send Enter afterwards, in case it pre-fills instead of submitting.
    return { args: [...base, '--prompt', text], initialPrompt: '\r' };
  }
  return { args: base, initialPrompt: `${text}\r` };
}
