import { cleanCliOutput } from '@darkmagicstudios/core';

const ALT_SCREEN_ENTER = '\x1b[?1049h';

const ALT_SCREEN_EXIT = '\x1b[?1049l';

const SELF_UPDATE_WHOLE_LINE =
  /^run\s+opencode\s+to\s+use\s+(?:v)?\d[\d.A-Za-z-]*$/i;

export const OPENCODE_OUTPUT_TAIL_CHARS = 8192;

export const OPENCODE_POST_ALT_TAIL_CHARS = 2048;

export const OPENCODE_FALLBACK_EPILOGUE_LINES = 10;

export const OPENCODE_EXIT_EPILOGUE_GRACE_MS = 400;

export const OPENCODE_QUICK_EXIT_AFTER_RESTART_MS = 4000;

export function stripTerminalAnsi(text: string): string {
  return cleanCliOutput(text);
}

function linesMatchEpilogue(text: string): boolean {
  if (!text) return false;
  const cleaned = stripTerminalAnsi(text);
  for (const line of cleaned.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (SELF_UPDATE_WHOLE_LINE.test(trimmed)) return true;
  }
  return false;
}

export class OpenCodeOutputTail {
  private text = '';

  private postAlt = '';

  private sawAltEnter = false;

  private sawAltExit = false;

  constructor(private readonly maxChars = OPENCODE_OUTPUT_TAIL_CHARS) {}

  append(chunk: string): void {
    if (!chunk) return;
    this.text += chunk;
    if (this.text.includes(ALT_SCREEN_ENTER)) this.sawAltEnter = true;
    if (this.text.includes(ALT_SCREEN_EXIT)) this.sawAltExit = true;
    this.refreshPostAltFromText();
    if (this.text.length > this.maxChars) {
      this.text = this.text.slice(-this.maxChars);
      this.refreshPostAltFromText();
    }
    if (this.postAlt.length > OPENCODE_POST_ALT_TAIL_CHARS) {
      this.postAlt = this.postAlt.slice(-OPENCODE_POST_ALT_TAIL_CHARS);
    }
  }

  snapshot(): string {
    return this.text;
  }

  snapshotForSignal(): string {
    if (this.sawAltEnter && !this.sawAltExit) return '';
    if (this.sawAltExit) return this.postAlt;
    if (!this.sawAltEnter && !this.sawAltExit) {
      const lines = this.text.split('\n').map((line) => line.trim()).filter(Boolean);
      return lines.slice(-OPENCODE_FALLBACK_EPILOGUE_LINES).join('\n');
    }
    return '';
  }

  hasAlternateScreenEnter(): boolean {
    return this.sawAltEnter;
  }

  hasAlternateScreenExit(): boolean {
    return this.sawAltExit;
  }

  private refreshPostAltFromText(): void {
    const markerAt = this.text.lastIndexOf(ALT_SCREEN_EXIT);
    if (markerAt === -1) return;
    this.postAlt = this.text.slice(markerAt + ALT_SCREEN_EXIT.length);
  }
}

export function opencodeSelfUpdateExitSignal(scanText: string): boolean {
  return linesMatchEpilogue(scanText);
}

export interface OpenCodeRestartState {
  restartedAt: number | null;
}

export function freshOpenCodeRestartState(): OpenCodeRestartState {
  return { restartedAt: null };
}

export function planOpenCodeAutoRestart(
  state: OpenCodeRestartState,
  signal: boolean,
  now: number,
): { restart: boolean; state: OpenCodeRestartState } {
  if (!signal) return { restart: false, state };
  if (blockOpenCodeRestartLoop(state, now)) return { restart: false, state };
  return {
    restart: true,
    state: { restartedAt: now },
  };
}

export function blockOpenCodeRestartLoop(
  state: OpenCodeRestartState,
  exitedAt: number,
): boolean {
  return (
    state.restartedAt !== null &&
    exitedAt - state.restartedAt < OPENCODE_QUICK_EXIT_AFTER_RESTART_MS
  );
}

export function isOpenCodeProgram(program: string): boolean {
  const base = program.split(/[\\/]/).filter(Boolean).pop()?.toLowerCase() ?? '';
  return base === 'opencode' || base.startsWith('opencode.');
}
