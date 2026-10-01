import { toast } from 'sonner';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { useSettings } from '@/features/settings/store';
import { terminalThemeFromTokens } from './theme';

const ALT_ARROW_FINAL: Record<string, string> = {
  ArrowUp: 'A',
  ArrowDown: 'B',
  ArrowRight: 'C',
  ArrowLeft: 'D',
};

export interface XtermSession {
  terminal: Terminal;
  fit: FitAddon;
  container: HTMLDivElement;
  termId: number | null;
  unlisteners: Array<() => void>;
  killed: boolean;
  exited: boolean;
}

export function createXtermSession(): XtermSession {
  const container = document.createElement('div');
  container.style.width = '100%';
  container.style.height = '100%';
  const terminal = new Terminal({
    fontFamily: useSettings.getState().terminalFont || "'JetBrains Mono', monospace",
    fontSize: 12,
    cursorBlink: true,
    scrollback: 5000,
    theme: terminalThemeFromTokens(),
  });
  const fit = new FitAddon();
  terminal.loadAddon(fit);
  terminal.onSelectionChange(() => {
    if (!useSettings.getState().terminalCopyOnSelect) return;
    if (!terminal.hasSelection()) return;
    const text = terminal.getSelection();
    if (!text) return;
    void navigator.clipboard.writeText(text).catch(() => undefined);
  });
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;
    const altArrow = ALT_ARROW_FINAL[event.key];
    if (altArrow && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      terminal.input(`\x1b[1;3${altArrow}`);
      return false;
    }
    if (!event.ctrlKey || !event.shiftKey) return true;
    const key = event.key.toLowerCase();
    if (key === 'c') {
      if (!terminal.hasSelection()) return false;
      const text = terminal.getSelection();
      if (text) void navigator.clipboard.writeText(text).catch(() => undefined);
      return false;
    }
    if (key === 'v') {
      void (async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text) terminal.paste(text);
        } catch {
          toast.error('Could not read clipboard');
        }
      })();
      return false;
    }
    return true;
  });
  return {
    terminal,
    fit,
    container,
    termId: null,
    unlisteners: [],
    killed: false,
    exited: false,
  };
}

export function copyTerminalSelection(session: XtermSession): void {
  const text = session.terminal.getSelection();
  if (!text) return;
  void navigator.clipboard
    .writeText(text)
    .then(() => session.terminal.focus())
    .catch(() => {
      toast.error('Could not copy to clipboard');
    });
}

export function pasteClipboardIntoTerminal(session: XtermSession): void {
  void (async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) session.terminal.paste(text);
      session.terminal.focus();
    } catch {
      toast.error('Could not read clipboard');
    }
  })();
}
