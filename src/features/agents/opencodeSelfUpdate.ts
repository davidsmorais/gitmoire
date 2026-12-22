import { cleanCliOutput } from '@darkmagicstudios/core';

const SELF_UPDATE_LINE =
  /run\s+opencode\s+to\s+use\s+(?:v)?\d[\d.A-Za-z-]*/i;

export const OPENCODE_OUTPUT_TAIL_CHARS = 8192;

export const OPENCODE_QUICK_EXIT_AFTER_RESTART_MS = 4000;

export function stripTerminalAnsi(text: string): string {
  return cleanCliOutput(text);
}

export class OpenCodeOutputTail {
  private text = '';

  constructor(private readonly maxChars = OPENCODE_OUTPUT_TAIL_CHARS) {}

  append(chunk: string): void {
    if (!chunk) return;
    this.text += chunk;
    if (this.text.length > this.maxChars) {
      this.text = this.text.slice(-this.maxChars);
    }
  }

  snapshot(): string {
    return this.text;
  }
}

export function opencodeSelfUpdateExitSignal(text: string): boolean {
  return SELF_UPDATE_LINE.test(stripTerminalAnsi(text));
}

export interface OpenCodeRestartState {
  consumedAutoRestart: boolean;
  restartedAt: number | null;
}

export function freshOpenCodeRestartState(): OpenCodeRestartState {
  return { consumedAutoRestart: false, restartedAt: null };
}

export function planOpenCodeAutoRestart(
  state: OpenCodeRestartState,
  signal: boolean,
  now: number,
): { restart: boolean; state: OpenCodeRestartState } {
  if (!signal) return { restart: false, state };
  if (state.consumedAutoRestart) return { restart: false, state };
  return {
    restart: true,
    state: { consumedAutoRestart: true, restartedAt: now },
  };
}

export function blockOpenCodeRestartLoop(
  state: OpenCodeRestartState,
  exitedAt: number,
): boolean {
  return (
    state.consumedAutoRestart &&
    state.restartedAt !== null &&
    exitedAt - state.restartedAt < OPENCODE_QUICK_EXIT_AFTER_RESTART_MS
  );
}

export function isOpenCodeProgram(program: string): boolean {
  const base = program.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() ?? '';
  return base === 'opencode' || base.startsWith('opencode.');
}